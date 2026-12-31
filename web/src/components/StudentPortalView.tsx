"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Camera,
  CheckCircle2,
  Clock,
  Download,
  ImageUp,
  Loader2,
  ShieldCheck,
  UserX,
  X,
} from "lucide-react";
import type {
  AttendanceRecord,
  ClassSession,
  DetectorBackend,
  FaceSample,
  Student,
  TimeFormat,
  TinyInputSize,
} from "@/types/attendance";
import {
  buildEnrolledProfiles,
  detectFacesWithDescriptors,
  drawDetectionOverlay,
  loadFaceModels,
  matchDescriptor,
} from "@/lib/face-engine";
import {
  evaluateClassWindow,
  formatDateDMY,
  formatDisplayTime,
  formatEntryDelta,
  getTimeZoneShortLabel,
  getZonedDateParts,
} from "@/lib/date";
import { exportAttendanceCsv } from "@/lib/csv";
import { playFeedbackTone } from "@/lib/kiosk-utils";
import { FaceCaptureModal } from "@/components/FaceCaptureModal";

interface StudentPortalViewProps {
  section: "classes" | "face" | "attendance" | "profile";
  student: Student | null;
  allClasses: ClassSession[];
  myFaceSamples: FaceSample[];
  allAttendance: AttendanceRecord[];
  detector: DetectorBackend;
  tinyInputSize: TinyInputSize;
  distanceThreshold: number;
  soundEnabled: boolean;
  timeZone: string;
  timeFormat: TimeFormat;
  captureTarget: 20 | 35 | 50;
  mustChangePassword?: boolean;
  onJoinClass: (studentId: string, classId: string) => Promise<void>;
  onMarkSelfAttendance: (input: {
    studentId: string;
    studentName: string;
    classId: string;
    className: string;
    teacherId: string;
    teacherName: string;
    scheduledEntryTime: string;
    closingTime: string;
    status: "Present" | "Late";
    confidence: number;
    source: "student_portal";
  }) => Promise<{ created: boolean; record: AttendanceRecord }>;
  onSaveFaceSamples: (
    studentId: string,
    samples: Array<{ descriptor: number[]; thumbnail: string; poseLabel: string }>,
    mode: "replace" | "append"
  ) => Promise<void>;
  onClearFaceSamples: (studentId: string) => Promise<void>;
  onChangePassword: (newPassword: string) => Promise<void>;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

export function StudentPortalView({
  section,
  student,
  allClasses,
  myFaceSamples,
  allAttendance,
  detector,
  tinyInputSize,
  distanceThreshold,
  soundEnabled,
  timeZone,
  timeFormat,
  captureTarget,
  mustChangePassword = false,
  onJoinClass,
  onMarkSelfAttendance,
  onSaveFaceSamples,
  onClearFaceSamples,
  onChangePassword,
  onToast,
}: StudentPortalViewProps) {
  const [scanClass, setScanClass] = useState<ClassSession | null>(null);
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelLabel, setModelLabel] = useState("");
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [scanMatched, setScanMatched] = useState<"idle" | "ok" | "mismatch">("idle");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [updatingPwd, setUpdatingPwd] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const tzShort = getTimeZoneShortLabel(timeZone);
  const todayDMY = formatDateDMY(new Date(), timeZone);

  const myProfile = useMemo(() => {
    if (!student || myFaceSamples.length === 0) return [];
    return buildEnrolledProfiles([student], myFaceSamples);
  }, [student, myFaceSamples]);

  const myAttendance = useMemo(() => {
    if (!student) return [];
    return allAttendance.filter(
      (r) => r.studentId === student.id || r.studentName === student.name
    );
  }, [allAttendance, student]);

  const todayMarkedByClass = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of myAttendance) {
      if (r.attendanceDate === todayDMY) {
        map.set(r.classId, r);
      }
    }
    return map;
  }, [myAttendance, todayDMY]);

  const enrolledClasses = useMemo(() => {
    if (!student) return [];
    return allClasses.filter((c) => student.classIds?.includes(c.id));
  }, [allClasses, student]);

  const joinableClasses = useMemo(() => {
    if (!student) return [];
    return allClasses.filter((c) => !(student.classIds ?? []).includes(c.id));
  }, [allClasses, student]);

  const stopScanner = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopScanner(), [stopScanner]);

  const handleVerifiedCheckIn = useCallback(
    async (cls: ClassSession, confidence: number) => {
      if (!student) return;
      const win = evaluateClassWindow(cls.entryTime, cls.closingTime, timeZone);
      const classLabel = `${cls.name}${cls.section ? ` (${cls.section})` : ""}`;
      const res = await onMarkSelfAttendance({
        studentId: student.id,
        studentName: student.name,
        classId: cls.id,
        className: classLabel,
        teacherId: cls.teacherId,
        teacherName: cls.teacherName,
        scheduledEntryTime: cls.entryTime,
        closingTime: cls.closingTime,
        status: win.status,
        confidence,
        source: "student_portal",
      });
      if (soundEnabled) {
        playFeedbackTone(win.status === "Present" ? "present" : "late");
      }
      stopScanner();
      setScanMatched("ok");
      const displayTime = formatDisplayTime(
        res.record.attendanceTime,
        timeFormat,
        true
      );
      if (res.created) {
        setScanStatus(
          `Attendance marked ${win.status} at ${displayTime} ${tzShort} (${formatEntryDelta(res.record.deltaMinutes)})`
        );
        onToast(`${cls.name}: marked ${win.status} at ${displayTime}`, "success");
      } else {
        setScanStatus(`Already marked ${res.record.status} at ${displayTime} ${tzShort}`);
      }
    },
    [onMarkSelfAttendance, onToast, soundEnabled, stopScanner, student, timeFormat, timeZone, tzShort]
  );

  const startSelfScan = async (cls: ClassSession) => {
    setScanStatus(null);
    setScanMatched("idle");
    if (myProfile.length === 0) {
      setScanStatus("Enroll your face dataset first inside My face ID");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanStatus("Camera unavailable. Use Verify with photo below");
      return;
    }
    setModelLoading(true);
    try {
      await loadFaceModels(detector, (label) => setModelLabel(label));
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);

      const loop = async () => {
        if (!streamRef.current || !videoRef.current || !overlayRef.current) return;
        if (!busyRef.current && videoRef.current.readyState >= 2) {
          busyRef.current = true;
          try {
            const faces = await detectFacesWithDescriptors(
              videoRef.current,
              detector,
              tinyInputSize
            );
            const matches = faces.map((box) => ({
              box,
              match: matchDescriptor(box.descriptor, myProfile, distanceThreshold),
            }));
            drawDetectionOverlay(
              overlayRef.current,
              videoRef.current.videoWidth,
              videoRef.current.videoHeight,
              matches,
              { mirror: true }
            );
            const hit = matches.find((m) => m.match.matched);
            if (hit) {
              await handleVerifiedCheckIn(cls, hit.match.confidence);
              return;
            }
            if (matches.length > 0) {
              setScanMatched("mismatch");
              setScanStatus("Face does not match your registered profile");
            }
          } finally {
            busyRef.current = false;
          }
        }
        rafRef.current = requestAnimationFrame(() => {
          void loop();
        });
      };
      rafRef.current = requestAnimationFrame(() => {
        void loop();
      });
    } catch (err) {
      setScanStatus(
        err instanceof Error ? err.message : "Camera permission denied"
      );
    } finally {
      setModelLoading(false);
    }
  };

  const handlePhotoVerify = async (cls: ClassSession, file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    if (myProfile.length === 0) {
      setScanStatus("Enroll your face dataset first inside My face ID");
      return;
    }
    setModelLoading(true);
    setScanStatus(null);
    setScanMatched("idle");
    try {
      await loadFaceModels(detector, (label) => setModelLabel(label));
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Invalid image"));
        el.src = url;
      });
      const faces = await detectFacesWithDescriptors(img, detector, tinyInputSize);
      URL.revokeObjectURL(url);
      if (faces.length === 0) {
        setScanStatus("No face detected in photo");
        return;
      }
      const hit = faces
        .map((box) => matchDescriptor(box.descriptor, myProfile, distanceThreshold))
        .find((m) => m.matched);
      if (hit) {
        await handleVerifiedCheckIn(cls, hit.confidence);
      } else {
        setScanMatched("mismatch");
        setScanStatus("Face does not match your registered profile");
      }
    } catch (err) {
      setScanStatus(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setModelLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.trim().length < 6) {
      onToast("Password must be at least 6 characters", "error");
      return;
    }
    if (confirmPassword && newPassword !== confirmPassword) {
      onToast("Passwords do not match", "error");
      return;
    }
    setUpdatingPwd(true);
    try {
      await onChangePassword(newPassword.trim());
      setNewPassword("");
      setConfirmPassword("");
      onToast("Password updated in your account", "success");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to update password", "error");
    } finally {
      setUpdatingPwd(false);
    }
  };

  if (!student) {
    return (
      <div className="p-8 rounded-xl surface-card text-center">
        <div className="text-[15px] font-medium text-[var(--text-primary)]">
          No linked student record found
        </div>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Ask an administrator to link your account or register a student profile
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-view-enter">
      {mustChangePassword ? (
        <section className="p-5 rounded-xl surface-card border border-[var(--accent)] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Change your password
              </h3>
              <p className="text-[12px] text-[var(--text-secondary)]">
                You signed in with an initial password. Set a personal password you will remember — it updates in the database immediately.
              </p>
            </div>
          </div>
          <form onSubmit={handlePasswordSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="password"
              minLength={6}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (6+ chars)"
              className="h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
            />
            <input
              type="password"
              minLength={6}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
            />
            <button
              type="submit"
              disabled={updatingPwd}
              className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium cursor-pointer disabled:opacity-50"
            >
              {updatingPwd ? "Saving..." : "Save new password"}
            </button>
          </form>
        </section>
      ) : null}

      {section === "classes" ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                Enter class & check in
              </h2>
              <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                Welcome, {student.name} · Today {todayDMY} · Current time{" "}
                <span className="font-mono text-[13px]">
                  {formatDisplayTime(getZonedDateParts(timeZone).hms, timeFormat, true)} {tzShort}
                </span>
              </p>
            </div>
            {myFaceSamples.length === 0 ? (
              <button
                type="button"
                onClick={() => setShowEnrollModal(true)}
                className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                <Camera className="w-4 h-4" strokeWidth={1.5} />
                <span>Enroll my face first</span>
              </button>
            ) : null}
          </div>

          {myFaceSamples.length === 0 ? (
            <div className="p-4 rounded-xl surface-card flex items-start gap-2.5 text-[13px]">
              <ShieldCheck
                className="w-4 h-4 mt-0.5 shrink-0"
                strokeWidth={1.5}
                style={{ color: "var(--status-late)" }}
              />
              <span className="text-[var(--text-secondary)]">
                Your face dataset is not enrolled yet. Enroll your face samples before marking class attendance
              </span>
            </div>
          ) : null}

          <section className="space-y-3">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              My enrolled classes ({enrolledClasses.length})
            </h3>
            {enrolledClasses.length === 0 ? (
              <div className="p-6 rounded-xl surface-card text-[13px] text-[var(--text-muted)]">
                No classes joined yet. Join a class below to check in
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {enrolledClasses.map((cls) => {
                  const win = evaluateClassWindow(cls.entryTime, cls.closingTime, timeZone);
                  const marked = todayMarkedByClass.get(cls.id);
                  return (
                    <article
                      key={cls.id}
                      className="p-5 rounded-xl surface-card flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h4 className="text-[16px] font-medium text-[var(--text-primary)]">
                              {cls.name}
                              {cls.section ? ` (${cls.section})` : ""}
                            </h4>
                            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                              {cls.teacherName}
                              {cls.room ? ` · ${cls.room}` : ""}
                            </p>
                          </div>
                          <span
                            className="px-2 py-0.5 rounded-md text-[12px] font-medium shrink-0"
                            style={{
                              color:
                                marked?.status === "Late" || (!marked && win.status === "Late")
                                  ? "var(--status-late)"
                                  : "var(--status-present)",
                              backgroundColor:
                                marked?.status === "Late" || (!marked && win.status === "Late")
                                  ? "var(--status-late-bg)"
                                  : "var(--status-present-bg)",
                            }}
                          >
                            {marked ? marked.status : win.phase === "early" ? "Upcoming" : win.phase === "open" ? "Open" : "Late"}
                          </span>
                        </div>

                        <div className="p-3 rounded-lg surface-raised flex items-center justify-between text-[12px]">
                          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                            <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                            <span>Entry → Cutoff</span>
                          </span>
                          <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                            {formatDisplayTime(cls.entryTime, timeFormat, false)} →{" "}
                            {formatDisplayTime(cls.closingTime, timeFormat, false)}
                          </span>
                        </div>
                      </div>

                      {marked ? (
                        <div className="text-[12px] font-mono tabular-nums" style={{ color: "var(--status-present)" }}>
                          Checked in at {formatDisplayTime(marked.attendanceTime, timeFormat, true)} {tzShort} · {formatEntryDelta(marked.deltaMinutes)}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setScanClass(cls);
                            setScanStatus(null);
                            setScanMatched("idle");
                          }}
                          className="w-full h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Camera className="w-4 h-4" strokeWidth={1.5} />
                          <span>Enter class & scan face</span>
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {joinableClasses.length > 0 ? (
            <section className="space-y-3">
              <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                Available classes to join
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {joinableClasses.map((cls) => (
                  <div
                    key={cls.id}
                    className="p-4 rounded-xl surface-card flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                        {cls.name}
                      </div>
                      <div className="text-[12px] text-[var(--text-muted)] truncate font-mono">
                        {cls.teacherName} · {formatDisplayTime(cls.entryTime, timeFormat, false)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await onJoinClass(student.id, cls.id);
                        onToast(`Joined ${cls.name}`, "success");
                      }}
                      className="h-8 px-3 rounded-lg surface-raised hover:bg-[var(--accent)] hover:text-white text-[12px] font-medium text-[var(--text-primary)] shrink-0 transition-colors cursor-pointer"
                    >
                      Join
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {section === "face" ? (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                My face ID
              </h2>
              <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                Your 224×224 crops and 128-D descriptors are stored securely for class check-ins
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowEnrollModal(true)}
              className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <Camera className="w-4 h-4" strokeWidth={1.5} />
              <span>{myFaceSamples.length > 0 ? "Update my face" : "Enroll my face"}</span>
            </button>
          </div>

          <section className="p-5 rounded-xl surface-card">
            {myFaceSamples.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <div className="text-[14px] font-medium text-[var(--text-primary)]">
                  No face dataset yet
                </div>
                <p className="text-[13px] text-[var(--text-muted)]">
                  Capture 20 multi-angle photos (recommended) via webcam or upload clear front-facing images
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Saved samples: {myFaceSamples.length}
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
                  {myFaceSamples.map((s, idx) => (
                    <img
                      key={s.id}
                      src={s.thumbnail}
                      alt={`Face sample ${idx + 1}`}
                      className="aspect-square rounded-lg object-cover border border-[var(--border-hairline)]"
                    />
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {section === "attendance" ? (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                My attendance history
              </h2>
              <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                Showing only your personal records ({myAttendance.length} total entries)
              </p>
            </div>
            {myAttendance.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  exportAttendanceCsv(myAttendance, {
                    filename: `${student.registration}_attendance.csv`,
                    timeFormat,
                    timeZoneLabel: tzShort,
                  })
                }
                className="h-9 px-3.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>Download my CSV</span>
              </button>
            ) : null}
          </div>

          <section className="rounded-xl surface-card overflow-hidden">
            {myAttendance.length === 0 ? (
              <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
                No attendance logs recorded yet
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                      <th className="py-3 px-4 font-medium">Class</th>
                      <th className="py-3 px-4 font-medium">Date</th>
                      <th className="py-3 px-4 font-medium">Entry Time ({tzShort})</th>
                      <th className="py-3 px-4 font-medium">Delta</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
                    {myAttendance.map((rec) => (
                      <tr key={rec.id}>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[var(--text-primary)]">
                            {rec.className}
                          </div>
                          {rec.teacherName ? (
                            <div className="text-[12px] text-[var(--text-muted)]">
                              {rec.teacherName}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                          {rec.attendanceDate}
                        </td>
                        <td className="py-3 px-4 font-mono text-[12px] font-medium text-[var(--text-primary)] tabular-nums">
                          {formatDisplayTime(rec.attendanceTime, timeFormat, true)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                          {formatEntryDelta(rec.deltaMinutes)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className="px-2 py-0.5 rounded-md text-[12px] font-medium"
                            style={{
                              color:
                                rec.status === "Present"
                                  ? "var(--status-present)"
                                  : "var(--status-late)",
                              backgroundColor:
                                rec.status === "Present"
                                  ? "var(--status-present-bg)"
                                  : "var(--status-late-bg)",
                            }}
                          >
                            {rec.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {section === "profile" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-7 p-5 rounded-xl surface-card space-y-4">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)]">
              My registration profile
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[12px]">
              {[
                ["Name", student.name],
                ["Registration No", student.registration],
                ["Roll Number", student.roll],
                ["Department", student.department || "—"],
                ["Branch", student.branch || "—"],
                ["Section", student.section || "—"],
                ["Batch", student.batch || "—"],
                ["Registered By", student.registeredByName],
                ["Face Samples", `${myFaceSamples.length} crops`],
              ].map(([label, val]) => (
                <div key={label} className="p-3 rounded-lg surface-raised">
                  <div className="text-[var(--text-muted)]">{label}</div>
                  <div className="mt-0.5 font-mono text-[var(--text-primary)] font-medium">
                    {val}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-5 p-5 rounded-xl surface-card space-y-4">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              Change my password
            </h3>
            <form onSubmit={handlePasswordSubmit} className="space-y-3">
              <input
                type="password"
                minLength={6}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (6+ characters)"
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium cursor-pointer"
              >
                Update password
              </button>
            </form>
          </section>
        </div>
      ) : null}

      {/* Self-verification scanner modal */}
      {scanClass ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1C1917]/65"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl rounded-2xl surface-card overflow-hidden shadow-xl">
            <div className="px-5 py-4 hairline-b flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-medium text-[var(--text-primary)]">
                  Face check-in — {scanClass.name}
                </h3>
                <p className="text-[12px] font-mono text-[var(--text-muted)]">
                  {scanClass.teacherName} · {formatDisplayTime(scanClass.entryTime, timeFormat, false)} →{" "}
                  {formatDisplayTime(scanClass.closingTime, timeFormat, false)} {tzShort}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopScanner();
                  setScanClass(null);
                }}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="viewfinder-bracket">
                <div className="viewfinder-bracket-bottom relative aspect-[4/3] rounded-xl overflow-hidden bg-[#0E0D0C] border border-[var(--border-hairline)]">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                  <canvas
                    ref={overlayRef}
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  />
                  {!cameraActive && !modelLoading ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                      {scanMatched === "ok" ? (
                        <CheckCircle2 className="w-10 h-10 text-[#6EE7B7] mb-3" />
                      ) : scanMatched === "mismatch" ? (
                        <UserX className="w-10 h-10 text-[#FCA5A5] mb-3" />
                      ) : (
                        <Camera className="w-10 h-10 text-[#9A9186] mb-3" strokeWidth={1.4} />
                      )}
                      <div className="text-[15px] font-medium text-[#F5F0E8]">
                        {scanMatched === "ok"
                          ? "Check-in confirmed"
                          : `Verify face for ${student.name}`}
                      </div>
                      <p className="mt-1 text-[12px] text-[#CFC7BC] max-w-sm">
                        Only a face matching your enrolled 128-D descriptors can mark attendance for this class
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => void startSelfScan(scanClass)}
                          className="h-9 px-4 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Camera className="w-4 h-4" strokeWidth={1.5} />
                          <span>Start face scan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="h-9 px-3.5 rounded-lg bg-[#24211E] hover:bg-[#322E2A] text-[#F5F0E8] text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
                        >
                          <ImageUp className="w-4 h-4" strokeWidth={1.5} />
                          <span>Verify photo</span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {modelLoading ? (
                    <div className="absolute inset-0 bg-[#0E0D0C]/90 flex flex-col items-center justify-center p-6 text-center z-20">
                      <Loader2 className="w-7 h-7 text-[#6EE7B7] animate-spin mb-2" />
                      <div className="text-[13px] text-[#F5F0E8]">{modelLabel}</div>
                    </div>
                  ) : null}
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  void handlePhotoVerify(scanClass, e.target.files?.[0]);
                  e.target.value = "";
                }}
              />

              {scanStatus ? (
                <div
                  className="px-3.5 py-2.5 rounded-lg text-[13px] font-medium"
                  style={{
                    color:
                      scanMatched === "ok"
                        ? "var(--status-present)"
                        : scanMatched === "mismatch"
                          ? "var(--status-absent)"
                          : "var(--text-primary)",
                    backgroundColor:
                      scanMatched === "ok"
                        ? "var(--status-present-bg)"
                        : scanMatched === "mismatch"
                          ? "var(--status-absent-bg)"
                          : "var(--bg-raised)",
                  }}
                >
                  {scanStatus}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {showEnrollModal ? (
        <FaceCaptureModal
          student={student}
          existingSamples={myFaceSamples}
          defaultTarget={captureTarget}
          detector={detector}
          tinyInputSize={tinyInputSize}
          onSaveSamples={onSaveFaceSamples}
          onClearSamples={onClearFaceSamples}
          onClose={() => setShowEnrollModal(false)}
          onToast={onToast}
        />
      ) : null}
    </div>
  );
}

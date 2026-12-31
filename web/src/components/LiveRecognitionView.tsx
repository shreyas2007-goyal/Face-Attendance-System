"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  ImageUp,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldCheck,
  Unlock,
  UserX,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  AppTab,
  AttendanceRecord,
  ClassSession,
  FaceSample,
  RecognitionSettings,
  SessionEvent,
  Student,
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
import { GENERAL_CLASS_ID, GENERAL_CLASS_NAME } from "@/lib/db";
import { playFeedbackTone, verifyPin } from "@/lib/kiosk-utils";

interface LiveRecognitionViewProps {
  classes: ClassSession[];
  students: Student[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  settings: RecognitionSettings;
  clockTime: string;
  onUpdateSettings: (patch: Partial<RecognitionSettings>) => void;
  onMarkAttendance: (input: {
    studentId?: string;
    studentName: string;
    classId: string;
    className: string;
    teacherId?: string;
    teacherName?: string;
    scheduledEntryTime: string;
    closingTime: string;
    status: "Present" | "Late";
    confidence?: number;
    source: "webcam" | "photo";
  }) => Promise<{ created: boolean; record: AttendanceRecord }>;
  onNavigate: (tab: AppTab) => void;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

export function LiveRecognitionView({
  classes,
  students,
  faceSamples,
  attendance,
  settings,
  clockTime,
  onUpdateSettings,
  onMarkAttendance,
  onNavigate,
  onToast,
}: LiveRecognitionViewProps) {
  const [inputMode, setInputMode] = useState<"webcam" | "photo">("webcam");
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [modelLoading, setModelLoading] = useState(false);
  const [modelLabel, setModelLabel] = useState("");
  const [modelProgress, setModelProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [lastFrameMs, setLastFrameMs] = useState<number | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoSummary, setPhotoSummary] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [detectedCount, setDetectedCount] = useState(0);
  const [projectorMode, setProjectorMode] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [showUnlockPrompt, setShowUnlockPrompt] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [spotlightEvent, setSpotlightEvent] = useState<SessionEvent | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const photoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeLoopRef = useRef(false);
  const lastInferStartRef = useRef(0);
  const processingRef = useRef(false);
  const recentEventMapRef = useRef<Map<string, number>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoUrlRef = useRef<string | null>(null);
  const spotlightTimerRef = useRef<number | null>(null);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === settings.activeClassId) ?? null,
    [classes, settings.activeClassId]
  );

  const activeClassId = activeClass?.id ?? GENERAL_CLASS_ID;
  const activeClassName = activeClass
    ? `${activeClass.name}${activeClass.section ? ` (${activeClass.section})` : ""}`
    : GENERAL_CLASS_NAME;
  const scheduledEntryTime = activeClass?.entryTime ?? settings.entryTime;
  const closingTime = activeClass?.closingTime ?? settings.closingTime;
  const windowInfo = evaluateClassWindow(scheduledEntryTime, closingTime, settings.timeZone);
  const tzShort = getTimeZoneShortLabel(settings.timeZone);

  const todayDMY = formatDateDMY(new Date(), settings.timeZone);
  const classTodayStats = useMemo(() => {
    const enrolledStudents = activeClass
      ? students.filter((s) => s.classIds?.includes(activeClass.id)).length
      : students.length;
    let present = 0;
    let late = 0;
    for (const r of attendance) {
      if (r.attendanceDate !== todayDMY) continue;
      if (r.classId !== activeClassId) continue;
      if (r.status === "Present") present += 1;
      else late += 1;
    }
    return {
      enrolled: enrolledStudents,
      present,
      late,
      remaining: Math.max(0, enrolledStudents - (present + late)),
    };
  }, [activeClass, activeClassId, attendance, students, todayDMY]);

  const profiles = useMemo(
    () =>
      buildEnrolledProfiles(
        students,
        faceSamples,
        activeClass?.id,
        settings.matchOnlyActiveClass && Boolean(activeClass)
      ),
    [students, faceSamples, activeClass, settings.matchOnlyActiveClass]
  );

  const profilesRef = useRef(profiles);
  const settingsRef = useRef(settings);
  const classCtxRef = useRef({
    id: activeClassId,
    name: activeClassName,
    teacherId: activeClass?.teacherId,
    teacherName: activeClass?.teacherName,
    entryTime: scheduledEntryTime,
    closingTime,
  });
  const projectorRef = useRef(projectorMode);

  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    classCtxRef.current = {
      id: activeClassId,
      name: activeClassName,
      teacherId: activeClass?.teacherId,
      teacherName: activeClass?.teacherName,
      entryTime: scheduledEntryTime,
      closingTime,
    };
  }, [
    activeClassId,
    activeClassName,
    activeClass?.teacherId,
    activeClass?.teacherName,
    scheduledEntryTime,
    closingTime,
  ]);
  useEffect(() => {
    projectorRef.current = projectorMode;
  }, [projectorMode]);

  const stopCamera = useCallback(() => {
    activeLoopRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    const ctx = overlayRef.current?.getContext("2d");
    if (ctx && overlayRef.current) {
      ctx.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
    }
    setCameraActive(false);
    setDetectedCount(0);
    setLastFrameMs(null);
    setFps(null);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      if (photoUrlRef.current) {
        URL.revokeObjectURL(photoUrlRef.current);
        photoUrlRef.current = null;
      }
      if (spotlightTimerRef.current !== null) {
        window.clearTimeout(spotlightTimerRef.current);
      }
    };
  }, [stopCamera]);

  // Keep live MediaStream attached when toggling between normal and projector video nodes
  useEffect(() => {
    if (!cameraActive || !streamRef.current || !videoRef.current) return;
    if (videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {
        // Ignore autoplay interruption
      });
    }
  }, [projectorMode, cameraActive, inputMode]);

  // Keep projectorMode in sync if user exits native fullscreen via Escape
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && projectorRef.current && !isLocked) {
        setProjectorMode(false);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [isLocked]);

  const ensureModels = useCallback(async () => {
    setModelLoading(true);
    setModelProgress(12);
    try {
      await loadFaceModels(settingsRef.current.detector, (label, pct) => {
        setModelLabel(label);
        setModelProgress(pct);
      });
      return true;
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to initialize recognition models"
      );
      return false;
    } finally {
      setModelLoading(false);
    }
  }, []);

  const flashSpotlight = useCallback((ev: SessionEvent) => {
    setSpotlightEvent(ev);
    if (spotlightTimerRef.current !== null) {
      window.clearTimeout(spotlightTimerRef.current);
    }
    spotlightTimerRef.current = window.setTimeout(() => {
      setSpotlightEvent(null);
    }, 3600);
  }, []);

  const recordDetectionEvent = useCallback(
    async (
      match: ReturnType<typeof matchDescriptor>,
      source: "webcam" | "photo"
    ) => {
      const nowMs = Date.now();
      const cls = classCtxRef.current;
      const key = `${cls.id}:${match.matched && match.student ? match.student.id : "unknown"}`;
      const lastSeen = recentEventMapRef.current.get(key) ?? 0;
      const cooldown = source === "photo" ? 0 : 5000;
      if (nowMs - lastSeen < cooldown) return;
      recentEventMapRef.current.set(key, nowMs);

      const zonedNow = getZonedDateParts(settingsRef.current.timeZone);
      const timeStr = zonedNow.hms;
      let eventStatus: SessionEvent["status"] = "Unknown";
      let deltaMinutes: number | undefined;

      if (match.matched && match.student) {
        if (settingsRef.current.autoMarkAttendance) {
          const liveWin = evaluateClassWindow(
            cls.entryTime,
            cls.closingTime,
            settingsRef.current.timeZone
          );
          deltaMinutes = liveWin.deltaFromEntry;
          const result = await onMarkAttendance({
            studentId: match.student.id,
            studentName: match.student.name,
            classId: cls.id,
            className: cls.name,
            teacherId: cls.teacherId,
            teacherName: cls.teacherName,
            scheduledEntryTime: cls.entryTime,
            closingTime: cls.closingTime,
            status: liveWin.status,
            confidence: match.confidence,
            source,
          });
          eventStatus = result.created ? liveWin.status : "Already marked";
          if (result.created) {
            if (settingsRef.current.soundEnabled) {
              playFeedbackTone(liveWin.status === "Present" ? "present" : "late");
            }
            onToast(
              `${match.student.name} marked ${liveWin.status} at ${formatDisplayTime(timeStr, settingsRef.current.timeFormat, true)}`,
              "success"
            );
          }
        } else {
          eventStatus = "Recognized";
        }
      } else if (settingsRef.current.soundEnabled && source === "photo") {
        playFeedbackTone("unknown");
      }

      const ev: SessionEvent = {
        id: `${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
        studentName: match.matched && match.student ? match.student.name : "Unknown Face",
        registration: match.student?.registration,
        className: cls.name,
        status: eventStatus,
        confidence: match.confidence,
        distance: match.distance,
        timestamp: timeStr,
        deltaMinutes,
        source,
      };
      setEvents((prev) => [ev, ...prev.slice(0, 29)]);
      if (match.matched || !settingsRef.current.hideUnknownInProjector) {
        flashSpotlight(ev);
      }
    },
    [flashSpotlight, onMarkAttendance, onToast]
  );

  const startCamera = useCallback(
    async (overrideFacing?: "user" | "environment") => {
      setErrorMsg(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMsg(
          "Camera API is unavailable here. Use Photo test mode to verify recognition"
        );
        return;
      }

      const ok = await ensureModels();
      if (!ok) return;

      const mode = overrideFacing ?? facingMode;
      try {
        stopCamera();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: mode,
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `Unable to access camera: ${err.message}`
            : "Camera permission was denied"
        );
      }
    },
    [ensureModels, facingMode, stopCamera]
  );

  // Adaptive requestAnimationFrame recognition loop (never stacks overlapping frames)
  useEffect(() => {
    if (!cameraActive || inputMode !== "webcam") return;
    activeLoopRef.current = true;

    const tick = async (timestamp: number) => {
      if (!activeLoopRef.current) return;

      const minGap = settingsRef.current.detector === "ssd" ? 280 : 120;
      if (
        !processingRef.current &&
        timestamp - lastInferStartRef.current >= minGap
      ) {
        const video = videoRef.current;
        const overlay = overlayRef.current;
        if (video && overlay && video.readyState >= 2 && video.videoWidth > 0) {
          processingRef.current = true;
          lastInferStartRef.current = timestamp;
          const t0 = performance.now();
          try {
            const s = settingsRef.current;
            const faces = await detectFacesWithDescriptors(
              video,
              s.detector,
              s.tinyInputSize
            );
            const matches = faces.map((box) => ({
              box,
              match: matchDescriptor(
                box.descriptor,
                profilesRef.current,
                s.distanceThreshold
              ),
            }));

            drawDetectionOverlay(overlay, video.videoWidth, video.videoHeight, matches, {
              mirror: facingMode === "user",
              showLandmarks: s.showLandmarks,
              hideUnknownLabel: s.hideUnknownInProjector,
              projectorMode: projectorRef.current,
            });

            const elapsed = Math.max(1, Math.round(performance.now() - t0));
            setDetectedCount(matches.length);
            setLastFrameMs(elapsed);
            setFps(Math.min(30, Math.max(1, Math.round(1000 / Math.max(elapsed, minGap)))));

            for (const item of matches) {
              void recordDetectionEvent(item.match, "webcam");
            }
          } catch (err) {
            setErrorMsg(
              err instanceof Error ? err.message : "Recognition loop error"
            );
          } finally {
            processingRef.current = false;
          }
        }
      }

      if (activeLoopRef.current) {
        rafRef.current = requestAnimationFrame((ts) => {
          void tick(ts);
        });
      }
    };

    rafRef.current = requestAnimationFrame((ts) => {
      void tick(ts);
    });

    return () => {
      activeLoopRef.current = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraActive, inputMode, facingMode, recordDetectionEvent]);

  const enterProjector = useCallback(async () => {
    setInputMode("webcam");
    setProjectorMode(true);
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // Fallback CSS fullscreen overlay still fills 100% of viewport
      }
    }
    if (!cameraActive && !modelLoading) {
      void startCamera();
    }
  }, [cameraActive, modelLoading, startCamera]);

  const requestExitProjector = useCallback(async () => {
    if (isLocked && settings.kioskPinHash) {
      setShowUnlockPrompt(true);
      setPinError(null);
      return;
    }
    setProjectorMode(false);
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore
      }
    }
  }, [isLocked, settings.kioskPinHash]);

  const handleToggleLock = useCallback(() => {
    if (!isLocked) {
      if (!settings.kioskPinHash) {
        onToast("Set a 4-digit kiosk PIN in Engine & settings first", "info");
        return;
      }
      setIsLocked(true);
      onToast("Projector controls locked with PIN", "info");
    } else {
      setShowUnlockPrompt(true);
      setPinError(null);
    }
  }, [isLocked, settings.kioskPinHash, onToast]);

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifyPin(pinInput, settings.kioskPinHash);
    if (!ok) {
      setPinError("Incorrect PIN");
      return;
    }
    setIsLocked(false);
    setShowUnlockPrompt(false);
    setPinInput("");
    setPinError(null);
    onToast("Controls unlocked", "success");
  };

  // Keyboard shortcuts (Space: start/stop, P: projector, L: landmarks)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (isLocked) return;

      if (e.key.toLowerCase() === "p") {
        e.preventDefault();
        if (projectorRef.current) void requestExitProjector();
        else void enterProjector();
      } else if (e.key.toLowerCase() === "l") {
        onUpdateSettings({ showLandmarks: !settingsRef.current.showLandmarks });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enterProjector, requestExitProjector, onUpdateSettings, isLocked]);

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) {
      setErrorMsg("Please select a valid image file (JPG, PNG, WebP)");
      return;
    }
    setErrorMsg(null);
    setPhotoSummary(null);
    setProcessingPhoto(true);

    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    const objectUrl = URL.createObjectURL(file);
    photoUrlRef.current = objectUrl;
    setPhotoPreviewUrl(objectUrl);

    try {
      const ok = await ensureModels();
      if (!ok) return;

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not decode the uploaded image"));
        el.src = objectUrl;
      });

      const faces = await detectFacesWithDescriptors(
        img,
        settings.detector,
        settings.tinyInputSize
      );
      const matches = faces.map((box) => ({
        box,
        match: matchDescriptor(box.descriptor, profiles, settings.distanceThreshold),
      }));

      if (photoCanvasRef.current) {
        drawDetectionOverlay(
          photoCanvasRef.current,
          img.naturalWidth,
          img.naturalHeight,
          matches,
          { mirror: false, showLandmarks: settings.showLandmarks }
        );
      }

      setDetectedCount(matches.length);
      if (matches.length === 0) {
        setPhotoSummary("No faces detected in this image");
      } else {
        const matchedCount = matches.filter((m) => m.match.matched).length;
        setPhotoSummary(
          `Detected ${matches.length} face${matches.length === 1 ? "" : "s"} — ${matchedCount} recognized, ${matches.length - matchedCount} unknown`
        );
        for (const item of matches) {
          await recordDetectionEvent(item.match, "photo");
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to process image"
      );
    } finally {
      setProcessingPhoto(false);
    }
  };

  const statusToneColor =
    windowInfo.status === "Present" ? "var(--status-present)" : "var(--status-late)";

  const unlockModal = showUnlockPrompt ? (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unlock-pin-title"
    >
      <form
        onSubmit={handleUnlockSubmit}
        className="w-full max-w-xs p-5 rounded-2xl surface-card space-y-4 shadow-xl"
      >
        <div>
          <h3 id="unlock-pin-title" className="text-[15px] font-medium text-[var(--text-primary)]">
            Unlock projector controls
          </h3>
          <p className="mt-1 text-[12px] text-[var(--text-muted)]">
            Enter your 4-digit kiosk PIN
          </p>
        </div>
        <input
          type="password"
          inputMode="numeric"
          maxLength={4}
          autoFocus
          value={pinInput}
          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
          placeholder="••••"
          className="w-full h-10 px-3 rounded-lg surface-raised font-mono text-center text-[18px] tracking-[0.4em] text-[var(--text-primary)] outline-none"
        />
        {pinError ? (
          <p className="text-[12px] text-[var(--status-absent)]">{pinError}</p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setShowUnlockPrompt(false);
              setPinInput("");
              setPinError(null);
            }}
            className="h-9 px-3 rounded-lg surface-raised text-[12px] font-medium text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[12px] font-medium cursor-pointer"
          >
            Unlock
          </button>
        </div>
      </form>
    </div>
  ) : null;

  // Fullscreen Classroom Projector / Kiosk Stage
  if (projectorMode) {
    return (
      <div
        ref={stageRef}
        className="fixed inset-0 z-[70] bg-[#070B12] text-slate-100 flex flex-col overflow-hidden"
      >
        {/* Top projector bar */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-800/80 flex items-center justify-between gap-4 shrink-0 bg-[#0B101C]">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md bg-blue-600/20 border border-blue-500/40 text-[12px] font-medium text-blue-300 shrink-0">
              Projector
            </span>
            <div className="min-w-0">
              <div className="text-[15px] sm:text-[17px] font-medium text-white truncate">
                {activeClassName}
              </div>
              <div className="text-[12px] font-mono text-slate-400 tabular-nums truncate">
                Entry {formatDisplayTime(scheduledEntryTime, settings.timeFormat, false)} → Cutoff {formatDisplayTime(closingTime, settings.timeFormat, false)} · {windowInfo.label}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden md:flex items-center gap-4 text-[13px] font-mono tabular-nums mr-2">
              <span className="text-emerald-400">P {classTodayStats.present}</span>
              <span className="text-amber-400">L {classTodayStats.late}</span>
              <span className="text-slate-400">Rem {classTodayStats.remaining}</span>
            </div>

            <div className="px-3 h-9 rounded-lg bg-slate-900 border border-slate-800 font-mono text-[14px] sm:text-[16px] font-medium tabular-nums text-white inline-flex items-center gap-1.5">
              <span>{clockTime ? formatDisplayTime(clockTime, settings.timeFormat, true) : "--:--:--"}</span>
              <span className="text-[12px] text-blue-400">{tzShort}</span>
            </div>

            <button
              type="button"
              onClick={handleToggleLock}
              className="h-9 w-9 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 inline-flex items-center justify-center text-slate-200 cursor-pointer"
              aria-label={isLocked ? "Unlock controls" : "Lock controls with PIN"}
              title={isLocked ? "Unlock controls" : "Lock controls with PIN"}
            >
              {isLocked ? (
                <Lock className="w-4 h-4 text-amber-400" strokeWidth={1.6} />
              ) : (
                <Unlock className="w-4 h-4" strokeWidth={1.6} />
              )}
            </button>

            <button
              type="button"
              onClick={() => void requestExitProjector()}
              className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[13px] font-medium text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" strokeWidth={1.5} />
              <span className="hidden sm:inline">Exit</span>
            </button>
          </div>
        </header>

        {/* Main edge-to-edge camera stage */}
        <div className="relative flex-1 min-h-0 flex items-center justify-center bg-[#05080F] p-3 sm:p-5">
          <div className="viewfinder-bracket relative w-full h-full max-w-[1600px] rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
            <div className="viewfinder-bracket-bottom relative w-full h-full">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${
                  facingMode === "user" ? "scale-x-[-1]" : ""
                }`}
              />
              <canvas
                ref={overlayRef}
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
              />

              {!cameraActive && !modelLoading ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                  <Camera className="w-12 h-12 text-slate-500 mb-3" strokeWidth={1.4} />
                  <div className="text-[20px] font-medium text-white">
                    Projector scanner ready
                  </div>
                  <p className="mt-1.5 text-[14px] text-slate-400 max-w-md">
                    Camera feed runs locally inside this browser with live attendance logging for {activeClassName}
                  </p>
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="mt-6 h-11 px-6 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" strokeWidth={1.5} />
                    <span>Start recognition</span>
                  </button>
                </div>
              ) : null}

              {modelLoading ? (
                <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center z-20">
                  <Loader2 className="w-8 h-8 text-blue-400 animate-spin mb-3" />
                  <div className="text-[15px] font-medium text-white">{modelLabel}</div>
                  <div className="mt-3 w-64 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-[#2563EB] transition-[width] duration-200"
                      style={{ width: `${modelProgress}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {/* High-visibility classroom recognition banner */}
              {spotlightEvent ? (
                <div className="absolute top-5 left-1/2 -translate-x-1/2 z-20 max-w-[92%]">
                  <div
                    className="px-5 py-3 rounded-xl border flex items-center gap-3.5 shadow-lg"
                    style={{
                      backgroundColor:
                        spotlightEvent.status === "Unknown"
                          ? "rgba(127, 29, 29, 0.94)"
                          : spotlightEvent.status === "Late"
                            ? "rgba(120, 53, 15, 0.94)"
                            : "rgba(6, 78, 59, 0.94)",
                      borderColor:
                        spotlightEvent.status === "Unknown"
                          ? "#EF4444"
                          : spotlightEvent.status === "Late"
                            ? "#F59E0B"
                            : "#10B981",
                    }}
                  >
                    {spotlightEvent.status === "Unknown" ? (
                      <UserX className="w-6 h-6 text-white shrink-0" strokeWidth={1.8} />
                    ) : (
                      <CheckCircle2 className="w-6 h-6 text-white shrink-0" strokeWidth={1.8} />
                    )}
                    <div className="min-w-0">
                      <div className="text-[18px] sm:text-[22px] font-medium text-white leading-tight truncate">
                        {spotlightEvent.studentName}
                      </div>
                      <div className="text-[12px] sm:text-[13px] font-mono text-white/90 tabular-nums">
                        {spotlightEvent.status} · Entry {formatDisplayTime(spotlightEvent.timestamp, settings.timeFormat, true)} {tzShort}
                        {typeof spotlightEvent.deltaMinutes === "number"
                          ? ` · ${formatEntryDelta(spotlightEvent.deltaMinutes)}`
                          : ""}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Bottom telemetry strip */}
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none z-10">
                <div className="px-3 py-1 rounded-md bg-slate-950/85 border border-slate-700/70 font-mono text-[12px] text-slate-200 tabular-nums">
                  Faces: {detectedCount}
                  {lastFrameMs !== null ? ` · ${lastFrameMs} ms` : ""}
                  {fps !== null ? ` · ${fps} fps` : ""}
                </div>
                <div className="px-3 py-1 rounded-md bg-slate-950/85 border border-slate-700/70 font-mono text-[12px] text-slate-200 tabular-nums">
                  {profiles.length} enrolled ·{" "}
                  {settings.detector === "ssd"
                    ? "SSD MobileNetV1"
                    : `Tiny ${settings.tinyInputSize}px`}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom projector recent check-ins ticker */}
        <footer className="min-h-[56px] px-4 sm:px-6 py-2.5 border-t border-slate-800/80 bg-[#0B101C] flex items-center justify-between gap-4 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-2 text-[12px] text-slate-400 shrink-0">
            <span className="font-medium text-slate-200">Recent</span>
            {events.length === 0 ? <span>Awaiting check-ins</span> : null}
          </div>
          <div className="flex items-center gap-2.5 overflow-x-auto">
            {events.slice(0, 5).map((ev) => (
              <div
                key={ev.id}
                className="px-3 py-1 rounded-lg bg-slate-900 border border-slate-800 flex items-center gap-2 shrink-0 text-[12px]"
              >
                <span className="font-medium text-white">{ev.studentName}</span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {formatDisplayTime(ev.timestamp, settings.timeFormat, true)}
                </span>
                <span
                  className="font-medium"
                  style={{
                    color:
                      ev.status === "Unknown"
                        ? "#F87171"
                        : ev.status === "Late"
                          ? "#FBBF24"
                          : "#34D399",
                  }}
                >
                  {ev.status}
                </span>
              </div>
            ))}
          </div>
          {!isLocked && cameraActive ? (
            <button
              type="button"
              onClick={stopCamera}
              className="h-8 px-3 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[12px] font-medium shrink-0 cursor-pointer"
            >
              Stop camera
            </button>
          ) : null}
        </footer>
        {unlockModal}
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Live face recognition
          </h2>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Class-wise recognition with exact entry time tracking and fullscreen projector mode
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex p-1 rounded-xl surface-raised">
            <button
              type="button"
              onClick={() => setInputMode("webcam")}
              className={`px-3 py-1.5 text-[12px] rounded-lg transition-colors cursor-pointer ${
                inputMode === "webcam"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Live webcam
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setInputMode("photo");
              }}
              className={`px-3 py-1.5 text-[12px] rounded-lg transition-colors cursor-pointer ${
                inputMode === "photo"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Photo test
            </button>
          </div>

          <button
            type="button"
            onClick={() => void enterProjector()}
            className="h-9 px-3.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 transition-colors cursor-pointer"
            title="Shortcut: P"
          >
            <Maximize2 className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>Projector view</span>
          </button>
        </div>
      </div>

      {profiles.length === 0 ? (
        <div className="p-4 rounded-xl surface-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-[13px]">
            <ShieldCheck
              className="w-4 h-4 mt-0.5 shrink-0"
              strokeWidth={1.5}
              style={{ color: "var(--status-late)" }}
            />
            <span className="text-[var(--text-secondary)]">
              No student faces are enrolled{settings.matchOnlyActiveClass && activeClass ? ` in ${activeClass.name}` : " yet"}. Faces still detect and display{" "}
              <span className="text-[var(--text-primary)] font-medium">Unknown Face</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("students")}
            className="h-8 px-3 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[12px] font-medium text-[var(--text-primary)] shrink-0 cursor-pointer"
          >
            Enroll faces
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Main Viewfinder */}
        <section className="lg:col-span-8 space-y-4">
          <div className="viewfinder-bracket">
            <div className="viewfinder-bracket-bottom relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-slate-950 border border-[var(--border-hairline)]">
              {inputMode === "webcam" ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      facingMode === "user" ? "scale-x-[-1]" : ""
                    }`}
                  />
                  <canvas
                    ref={overlayRef}
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  />

                  {!cameraActive && !modelLoading ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                      <Camera
                        className="w-9 h-9 text-slate-500 mb-3"
                        strokeWidth={1.4}
                      />
                      <div className="text-[15px] font-medium text-slate-200">
                        Camera stream ready
                      </div>
                      <p className="mt-1 text-[13px] text-slate-400 max-w-sm">
                        Green brackets identify enrolled students; red brackets flag unknown faces. Attendance saves once per class per day
                      </p>
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        className="mt-5 h-10 px-5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" strokeWidth={1.5} />
                        <span>Start recognition</span>
                      </button>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="relative w-full h-full flex items-center justify-center bg-slate-950">
                  {photoPreviewUrl ? (
                    <>
                      <img
                        ref={photoImgRef}
                        src={photoPreviewUrl}
                        alt="Recognition test input"
                        className="w-full h-full object-contain"
                      />
                      <canvas
                        ref={photoCanvasRef}
                        className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                      />
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center p-6">
                      <ImageUp
                        className="w-9 h-9 text-slate-500 mb-3"
                        strokeWidth={1.4}
                      />
                      <div className="text-[15px] font-medium text-slate-200">
                        Test recognition with a photo
                      </div>
                      <p className="mt-1 text-[13px] text-slate-400 max-w-sm">
                        Upload any portrait or group photo to run neural face detection and match descriptors without a webcam
                      </p>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="mt-5 h-10 px-5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
                      >
                        <ImageUp className="w-4 h-4" strokeWidth={1.5} />
                        <span>Upload photo</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {modelLoading || processingPhoto ? (
                <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-6 text-center z-20">
                  <Loader2 className="w-6 h-6 text-blue-400 animate-spin mb-3" />
                  <div className="text-[13px] font-medium text-white">
                    {modelLoading ? modelLabel : "Analyzing image faces"}
                  </div>
                  {modelLoading ? (
                    <div className="mt-3 w-56 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-[#2563EB] transition-[width] duration-200"
                        style={{ width: `${modelProgress}%` }}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              {cameraActive || photoPreviewUrl ? (
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none z-10">
                  <div className="px-2.5 py-1 rounded-md bg-slate-950/85 border border-slate-700/60 font-mono text-[12px] text-slate-200 tabular-nums">
                    Faces: {detectedCount}
                    {lastFrameMs !== null ? ` · ${lastFrameMs} ms` : ""}
                    {fps !== null ? ` · ${fps} fps` : ""}
                  </div>
                  <div className="px-2.5 py-1 rounded-md bg-slate-950/85 border border-slate-700/60 font-mono text-[12px] text-slate-200 tabular-nums">
                    {settings.detector === "ssd"
                      ? "SSD MobileNetV1"
                      : `Tiny ${settings.tinyInputSize}px`}
                  </div>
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
              void handlePhotoUpload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          {/* Controls bar */}
          <div className="p-3.5 rounded-xl surface-card flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {inputMode === "webcam" ? (
                <>
                  {cameraActive ? (
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="h-9 px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
                    >
                      <CameraOff className="w-4 h-4" strokeWidth={1.5} />
                      <span>Stop camera</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={modelLoading}
                      onClick={() => void startCamera()}
                      className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[var(--text-primary)] text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
                      <span>Start camera</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const next = facingMode === "user" ? "environment" : "user";
                      setFacingMode(next);
                      if (cameraActive) void startCamera(next);
                    }}
                    className="h-9 px-3 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{facingMode === "user" ? "Front cam" : "Rear cam"}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={processingPhoto || modelLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className={`h-9 px-3.5 rounded-lg text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                    photoPreviewUrl
                      ? "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white"
                      : "surface-raised hover:bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                  }`}
                >
                  <ImageUp className="w-4 h-4" strokeWidth={1.5} />
                  <span>{photoPreviewUrl ? "Test another photo" : "Select photo"}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ soundEnabled: !settings.soundEnabled })
                }
                className="h-9 w-9 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label={settings.soundEnabled ? "Mute chime" : "Enable chime"}
                title={settings.soundEnabled ? "Confirmation chime on" : "Confirmation chime muted"}
              >
                {settings.soundEnabled ? (
                  <Volume2 className="w-4 h-4" strokeWidth={1.5} />
                ) : (
                  <VolumeX className="w-4 h-4" strokeWidth={1.5} />
                )}
              </button>
            </div>

            <div className="flex items-center gap-4 text-[12px]">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={settings.autoMarkAttendance}
                  onChange={(e) =>
                    onUpdateSettings({ autoMarkAttendance: e.target.checked })
                  }
                  className="accent-[var(--accent)] w-3.5 h-3.5"
                />
                <span>Auto-mark</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={settings.showLandmarks}
                  onChange={(e) =>
                    onUpdateSettings({ showLandmarks: e.target.checked })
                  }
                  className="accent-[var(--accent)] w-3.5 h-3.5"
                />
                <span>68 landmarks</span>
              </label>
            </div>
          </div>

          {photoSummary ? (
            <p className="text-[13px] text-[var(--text-secondary)] px-3.5 py-2.5 rounded-lg surface-card">
              {photoSummary}
            </p>
          ) : null}

          {errorMsg ? (
            <p className="text-[13px] text-[var(--status-absent)] bg-[var(--status-absent-bg)] px-3.5 py-2.5 rounded-lg">
              {errorMsg}
            </p>
          ) : null}
        </section>

        {/* Right Session Panel */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="p-4 rounded-xl surface-card space-y-4">
            {/* Active Class Selector */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="active-class-select"
                  className="text-[12px] font-medium text-[var(--text-secondary)]"
                >
                  Active class
                </label>
                <button
                  type="button"
                  onClick={() => onNavigate("classes")}
                  className="text-[12px] text-[var(--accent-ink)] hover:underline cursor-pointer"
                >
                  Manage
                </button>
              </div>
              <select
                id="active-class-select"
                value={settings.activeClassId}
                onChange={(e) =>
                  onUpdateSettings({ activeClassId: e.target.value })
                }
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
              >
                <option value="">General session (custom times)</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                    {cls.section ? ` (${cls.section})` : ""} · {formatDisplayTime(cls.entryTime, settings.timeFormat, false)}–{formatDisplayTime(cls.closingTime, settings.timeFormat, false)}
                  </option>
                ))}
              </select>

              {activeClass ? (
                <label className="mt-2 inline-flex items-center gap-2 text-[12px] text-[var(--text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.matchOnlyActiveClass}
                    onChange={(e) =>
                      onUpdateSettings({ matchOnlyActiveClass: e.target.checked })
                    }
                    className="accent-[var(--accent)] w-3.5 h-3.5"
                  />
                  <span>Match only students in {activeClass.name}</span>
                </label>
              ) : null}
            </div>

            {/* Entry & Cutoff Schedule */}
            <div className="pt-3 hairline-t space-y-3">
              <div className="flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                  <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Entry & cutoff window</span>
                </span>
                <span
                  className="font-mono font-medium"
                  style={{ color: statusToneColor }}
                >
                  Marking {windowInfo.status}
                </span>
              </div>

              {activeClass ? (
                <div className="p-3 rounded-lg surface-raised flex items-center justify-between text-[12px]">
                  <span className="font-mono text-[var(--text-primary)] tabular-nums">
                    {formatDisplayTime(activeClass.entryTime, settings.timeFormat, false)} → {formatDisplayTime(activeClass.closingTime, settings.timeFormat, false)}
                  </span>
                  <span className="text-[var(--text-muted)] tabular-nums">
                    {windowInfo.label} · {tzShort}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="fallback-entry"
                      className="block text-[12px] text-[var(--text-muted)] mb-1"
                    >
                      Entry time
                    </label>
                    <input
                      id="fallback-entry"
                      type="time"
                      value={settings.entryTime}
                      onChange={(e) => {
                        if (/^\d{2}:\d{2}$/.test(e.target.value)) {
                          onUpdateSettings({ entryTime: e.target.value });
                        }
                      }}
                      className="w-full h-9 px-2.5 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] tabular-nums outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="closing-time-input"
                      className="block text-[12px] text-[var(--text-muted)] mb-1"
                    >
                      Late cutoff
                    </label>
                    <input
                      id="closing-time-input"
                      type="time"
                      value={settings.closingTime}
                      onChange={(e) => {
                        if (/^\d{2}:\d{2}$/.test(e.target.value)) {
                          onUpdateSettings({ closingTime: e.target.value });
                        }
                      }}
                      className="w-full h-9 px-2.5 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] tabular-nums outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Threshold */}
            <div className="pt-3 hairline-t">
              <div className="flex items-center justify-between text-[12px] mb-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  Match threshold
                </span>
                <span className="font-mono tabular-nums text-[var(--text-primary)]">
                  {settings.distanceThreshold.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min="0.38"
                max="0.65"
                step="0.01"
                value={settings.distanceThreshold}
                onChange={(e) =>
                  onUpdateSettings({ distanceThreshold: Number(e.target.value) })
                }
                className="w-full accent-[var(--accent)]"
                aria-label="Euclidean match distance threshold"
              />
              <div className="flex justify-between text-[12px] text-[var(--text-muted)] mt-1">
                <span>Stricter (0.38)</span>
                <span>Relaxed (0.65)</span>
              </div>
            </div>

            <div className="pt-2 hairline-t flex items-center justify-between text-[12px] tabular-nums">
              <span className="text-[var(--text-muted)]">Today in class</span>
              <span className="font-mono text-[var(--text-primary)]">
                {classTodayStats.present}P · {classTodayStats.late}L · {classTodayStats.remaining} left
              </span>
            </div>
          </div>

          {/* Session Detections Feed */}
          <div className="rounded-xl surface-card overflow-hidden">
            <div className="px-4 py-3 hairline-b flex items-center justify-between">
              <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
                Session detections
              </h3>
              {events.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setEvents([])}
                  className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Clear
                </button>
              ) : null}
            </div>

            {events.length === 0 ? (
              <div className="py-10 px-4 text-center text-[12px] text-[var(--text-muted)]">
                Live matches and entry times appear here during scanning
              </div>
            ) : (
              <ul className="max-h-[300px] overflow-y-auto divide-y divide-[var(--border-hairline)]">
                {events.map((ev) => {
                  const isUnknown = ev.status === "Unknown";
                  const isLate = ev.status === "Late";
                  return (
                    <li
                      key={ev.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isUnknown ? (
                          <UserX
                            className="w-4 h-4 shrink-0"
                            strokeWidth={1.5}
                            style={{ color: "var(--status-absent)" }}
                          />
                        ) : (
                          <CheckCircle2
                            className="w-4 h-4 shrink-0"
                            strokeWidth={1.5}
                            style={{
                              color: isLate
                                ? "var(--status-late)"
                                : "var(--status-present)",
                            }}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                            {ev.studentName}
                          </div>
                          <div className="font-mono text-[12px] text-[var(--text-muted)] tabular-nums truncate">
                            {formatDisplayTime(ev.timestamp, settings.timeFormat, true)} · {ev.confidence}%
                          </div>
                        </div>
                      </div>
                      <span
                        className="px-2 py-0.5 rounded-md text-[12px] font-medium shrink-0"
                        style={{
                          color: isUnknown
                            ? "var(--status-absent)"
                            : isLate
                              ? "var(--status-late)"
                              : "var(--status-present)",
                          backgroundColor: isUnknown
                            ? "var(--status-absent-bg)"
                            : isLate
                              ? "var(--status-late-bg)"
                              : "var(--status-present-bg)",
                        }}
                      >
                        {ev.status}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>
      {unlockModal}
    </div>
  );
}

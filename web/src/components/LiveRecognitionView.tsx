"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  ImageUp,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UserX,
} from "lucide-react";
import type {
  AppTab,
  AttendanceRecord,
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
  evaluateAttendanceStatus,
  formatDateDMY,
  formatTimeHMS,
} from "@/lib/date";

interface LiveRecognitionViewProps {
  students: Student[];
  faceSamples: FaceSample[];
  settings: RecognitionSettings;
  onUpdateSettings: (patch: Partial<RecognitionSettings>) => void;
  onMarkAttendance: (input: {
    studentId?: string;
    studentName: string;
    status: "Present" | "Late";
    confidence?: number;
    source: "webcam" | "photo";
  }) => Promise<{ created: boolean; record: AttendanceRecord }>;
  onNavigate: (tab: AppTab) => void;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

export function LiveRecognitionView({
  students,
  faceSamples,
  settings,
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
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoSummary, setPhotoSummary] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [detectedCount, setDetectedCount] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const photoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopTimerRef = useRef<number | null>(null);
  const processingRef = useRef(false);
  const recentEventMapRef = useRef<Map<string, number>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoUrlRef = useRef<string | null>(null);

  const profiles = useMemo(
    () => buildEnrolledProfiles(students, faceSamples),
    [students, faceSamples]
  );

  // Keep latest values readable inside the live recognition loop without restarting it
  const profilesRef = useRef(profiles);
  const settingsRef = useRef(settings);
  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const stopCamera = useCallback(() => {
    if (loopTimerRef.current !== null) {
      window.clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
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
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      if (photoUrlRef.current) {
        URL.revokeObjectURL(photoUrlRef.current);
        photoUrlRef.current = null;
      }
    };
  }, [stopCamera]);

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
        err instanceof Error ? err.message : "Failed to initialize recognition models."
      );
      return false;
    } finally {
      setModelLoading(false);
    }
  }, []);

  const recordDetectionEvent = useCallback(
    async (
      match: ReturnType<typeof matchDescriptor>,
      source: "webcam" | "photo"
    ) => {
      const nowMs = Date.now();
      const key = match.matched && match.student ? match.student.id : "unknown";
      const lastSeen = recentEventMapRef.current.get(key) ?? 0;
      const cooldown = source === "photo" ? 0 : 6000;
      if (nowMs - lastSeen < cooldown) return;
      recentEventMapRef.current.set(key, nowMs);

      const timeStr = formatTimeHMS();
      let eventStatus: SessionEvent["status"] = "Unknown";

      if (match.matched && match.student) {
        if (settingsRef.current.autoMarkAttendance) {
          const status = evaluateAttendanceStatus(settingsRef.current.closingTime);
          const result = await onMarkAttendance({
            studentId: match.student.id,
            studentName: match.student.name,
            status,
            confidence: match.confidence,
            source,
          });
          eventStatus = result.created ? status : "Already marked";
          if (result.created) {
            onToast(`${match.student.name} marked ${status}.`, "success");
          }
        } else {
          eventStatus = "Recognized";
        }
      }

      setEvents((prev) => [
        {
          id: `${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
          studentName: match.matched && match.student ? match.student.name : "Unknown Face",
          registration: match.student?.registration,
          status: eventStatus,
          confidence: match.confidence,
          distance: match.distance,
          timestamp: timeStr,
          source,
        },
        ...prev.slice(0, 29),
      ]);
    },
    [onMarkAttendance, onToast]
  );

  const startCamera = useCallback(
    async (overrideFacing?: "user" | "environment") => {
      setErrorMsg(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMsg(
          "Camera API is not available here. Use Photo test mode to verify recognition."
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
            width: { ideal: 960 },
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
            : "Camera permission was denied."
        );
      }
    },
    [ensureModels, facingMode, stopCamera]
  );

  // Live inference loop
  useEffect(() => {
    if (!cameraActive || inputMode !== "webcam") return;

    loopTimerRef.current = window.setInterval(async () => {
      if (processingRef.current) return;
      const video = videoRef.current;
      const overlay = overlayRef.current;
      if (!video || !overlay || video.readyState < 2 || video.videoWidth === 0) {
        return;
      }

      processingRef.current = true;
      const t0 = performance.now();
      try {
        const s = settingsRef.current;
        const faces = await detectFacesWithDescriptors(video, s.detector);
        const matches = faces.map((box) => ({
          box,
          match: matchDescriptor(box.descriptor, profilesRef.current, s.distanceThreshold),
        }));

        drawDetectionOverlay(overlay, video.videoWidth, video.videoHeight, matches, {
          mirror: facingMode === "user",
          showLandmarks: s.showLandmarks,
        });

        setDetectedCount(matches.length);
        setLastFrameMs(Math.round(performance.now() - t0));

        for (const item of matches) {
          void recordDetectionEvent(item.match, "webcam");
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Recognition loop error."
        );
      } finally {
        processingRef.current = false;
      }
    }, 320);

    return () => {
      if (loopTimerRef.current !== null) {
        window.clearInterval(loopTimerRef.current);
        loopTimerRef.current = null;
      }
    };
  }, [cameraActive, inputMode, facingMode, recordDetectionEvent]);

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) {
      setErrorMsg("Please select a valid image file (JPG, PNG, WebP).");
      return;
    }
    setErrorMsg(null);
    setPhotoSummary(null);
    setProcessingPhoto(true);

    if (photoUrlRef.current) {
      URL.revokeObjectURL(photoUrlRef.current);
    }
    const objectUrl = URL.createObjectURL(file);
    photoUrlRef.current = objectUrl;
    setPhotoPreviewUrl(objectUrl);

    try {
      const ok = await ensureModels();
      if (!ok) return;

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not decode the uploaded image."));
        el.src = objectUrl;
      });

      const faces = await detectFacesWithDescriptors(img, settings.detector);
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
        setPhotoSummary("No faces detected in this image.");
      } else {
        const matchedCount = matches.filter((m) => m.match.matched).length;
        setPhotoSummary(
          `Detected ${matches.length} face${matches.length === 1 ? "" : "s"} — ${matchedCount} recognized, ${matches.length - matchedCount} unknown.`
        );
        for (const item of matches) {
          await recordDetectionEvent(item.match, "photo");
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to process image."
      );
    } finally {
      setProcessingPhoto(false);
    }
  };

  const currentStatus = evaluateAttendanceStatus(settings.closingTime);

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Live face recognition
          </h2>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Real-time webcam and photo recognition matching against local 128-D student embeddings.
          </p>
        </div>

        {/* Mode Segmented Control */}
        <div className="inline-flex p-1 rounded-xl surface-raised self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setInputMode("webcam")}
            className={`px-3.5 py-1.5 text-[13px] rounded-lg transition-colors cursor-pointer ${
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
            className={`px-3.5 py-1.5 text-[13px] rounded-lg transition-colors cursor-pointer ${
              inputMode === "photo"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Photo test
          </button>
        </div>
      </div>

      {profiles.length === 0 ? (
        <div className="p-4 rounded-xl surface-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-[13px]">
            <ShieldCheck
              className="w-4 h-4 mt-0.5 text-[var(--status-late)] shrink-0"
              strokeWidth={1.5}
            />
            <span className="text-[var(--text-secondary)]">
              No student faces are enrolled yet. Detection still runs and labels faces as{" "}
              <span className="text-[var(--text-primary)] font-medium">Unknown Face</span> until you enroll a student dataset.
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
        {/* Main Viewfinder Column */}
        <section className="lg:col-span-8 space-y-4">
          <div className="viewfinder-bracket">
            <div className="viewfinder-bracket-bottom relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-[var(--border-hairline)]">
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
                        Green brackets identify enrolled students; red brackets flag unknown faces. Duplicate check-ins on {formatDateDMY()} are blocked automatically.
                      </p>
                      <button
                        type="button"
                        onClick={() => startCamera()}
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
                        Upload any portrait or group photo to run neural face detection and match descriptors without opening a webcam.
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

              {/* Loading overlay */}
              {modelLoading || processingPhoto ? (
                <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-6 text-center z-20">
                  <Loader2 className="w-6 h-6 text-[var(--accent)] animate-spin mb-3" />
                  <div className="text-[13px] font-medium text-white">
                    {modelLoading ? modelLabel : "Analyzing image faces"}
                  </div>
                  {modelLoading ? (
                    <div className="mt-3 w-56 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-[width] duration-200"
                        style={{ width: `${modelProgress}%` }}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Quiet top-left telemetry strip when active */}
              {(cameraActive || photoPreviewUrl) ? (
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none z-10">
                  <div className="px-2.5 py-1 rounded-md bg-slate-950/80 border border-slate-700/60 font-mono text-[11px] text-slate-200 tabular-nums">
                    Faces: {detectedCount}
                    {lastFrameMs !== null ? ` · ${lastFrameMs} ms` : ""}
                  </div>
                  <div className="px-2.5 py-1 rounded-md bg-slate-950/80 border border-slate-700/60 font-mono text-[11px] text-slate-200 tabular-nums">
                    Model: {settings.detector === "ssd" ? "SSD MobileNetV1" : "TinyFaceDetector"}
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
                      onClick={() => startCamera()}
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
          {/* Closing time + Threshold card */}
          <div className="p-4 rounded-xl surface-card space-y-4">
            <div>
              <label
                htmlFor="closing-time-input"
                className="flex items-center justify-between text-[12px] font-medium text-[var(--text-secondary)] mb-1.5"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Attendance closing time</span>
                </span>
                <span
                  className="font-mono text-[11px]"
                  style={{
                    color:
                      currentStatus === "Present"
                        ? "var(--status-present)"
                        : "var(--status-late)",
                  }}
                >
                  Now → {currentStatus}
                </span>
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
                className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] tabular-nums outline-none"
              />
            </div>

            <div>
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
              <div className="flex justify-between text-[11px] text-[var(--text-muted)] mt-1">
                <span>Stricter (0.38)</span>
                <span>Relaxed (0.65)</span>
              </div>
            </div>

            <div className="pt-2 hairline-t flex items-center justify-between text-[12px]">
              <span className="text-[var(--text-muted)]">Enrolled profiles</span>
              <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                {profiles.length} ready
              </span>
            </div>
          </div>

          {/* Live detections feed */}
          <div className="rounded-xl surface-card overflow-hidden">
            <div className="px-4 py-3 hairline-b flex items-center justify-between">
              <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
                Session detections
              </h3>
              {events.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setEvents([])}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Clear
                </button>
              ) : null}
            </div>

            {events.length === 0 ? (
              <div className="py-10 px-4 text-center text-[12px] text-[var(--text-muted)]">
                Live matches and check-in statuses appear here during scanning.
              </div>
            ) : (
              <ul className="max-h-[340px] overflow-y-auto divide-y divide-[var(--border-hairline)]">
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
                            className="w-4 h-4 text-[var(--status-absent)] shrink-0"
                            strokeWidth={1.5}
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
                          <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                            {ev.timestamp} · {ev.confidence}% match
                          </div>
                        </div>
                      </div>
                      <span
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0"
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
    </div>
  );
}

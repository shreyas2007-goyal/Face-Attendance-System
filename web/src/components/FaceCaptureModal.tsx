"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  ImagePlus,
  Loader2,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type {
  DetectorBackend,
  FaceSample,
  Student,
  TinyInputSize,
} from "@/types/attendance";
import {
  cropFaceTo224DataUrl,
  detectFacesWithDescriptors,
  loadFaceModels,
} from "@/lib/face-engine";

interface FaceCaptureModalProps {
  student: Student;
  existingSamples: FaceSample[];
  defaultTarget: 20 | 35 | 50;
  detector: DetectorBackend;
  tinyInputSize: TinyInputSize;
  onSaveSamples: (
    studentId: string,
    samples: Array<{ descriptor: number[]; thumbnail: string; poseLabel: string }>,
    mode: "replace" | "append"
  ) => Promise<void>;
  onClearSamples: (studentId: string) => Promise<void>;
  onClose: () => void;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

const POSE_GUIDE = [
  "Look straight at camera",
  "Turn head slightly left",
  "Turn head slightly right",
  "Tilt head slightly up",
  "Tilt head slightly down",
];

interface DraftSample {
  descriptor: number[];
  thumbnail: string;
  poseLabel: string;
}

export function FaceCaptureModal({
  student,
  existingSamples,
  defaultTarget,
  detector,
  tinyInputSize,
  onSaveSamples,
  onClearSamples,
  onClose,
  onToast,
}: FaceCaptureModalProps) {
  const [sourceMode, setSourceMode] = useState<"webcam" | "upload">("webcam");
  const [target, setTarget] = useState<20 | 35 | 50>(defaultTarget);
  const [drafts, setDrafts] = useState<DraftSample[]>([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelLabel, setModelLabel] = useState("");
  const [modelProgress, setModelProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureTimerRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentPoseIndex = Math.min(
    POSE_GUIDE.length - 1,
    Math.floor((drafts.length / Math.max(1, target)) * POSE_GUIDE.length)
  );
  const currentPose = POSE_GUIDE[currentPoseIndex] ?? POSE_GUIDE[0];

  const stopCamera = useCallback(() => {
    setCapturing(false);
    if (captureTimerRef.current !== null) {
      window.clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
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
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const ensureModels = useCallback(async () => {
    setModelLoading(true);
    setModelProgress(10);
    try {
      await loadFaceModels(detector, (label, percent) => {
        setModelLabel(label);
        setModelProgress(percent);
      });
      return true;
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Unable to load face recognition models."
      );
      return false;
    } finally {
      setModelLoading(false);
    }
  }, [detector]);

  const startCamera = useCallback(async () => {
    setStatusMessage(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatusMessage(
        "Camera API is unavailable in this browser. Switch to Upload photos instead."
      );
      return;
    }

    const ok = await ensureModels();
    if (!ok) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: "user",
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      setStatusMessage("Camera ready. Press Start capturing and follow the pose prompts.");
    } catch (err) {
      setStatusMessage(
        err instanceof Error
          ? `Camera access failed: ${err.message}`
          : "Camera permission was denied."
      );
    }
  }, [ensureModels]);

  useEffect(() => {
    if (!capturing || !cameraActive) return;

    captureTimerRef.current = window.setInterval(async () => {
      if (busyRef.current) return;
      const video = videoRef.current;
      const overlay = overlayRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      busyRef.current = true;
      try {
        const faces = await detectFacesWithDescriptors(video, detector, tinyInputSize);
        if (overlay) {
          overlay.width = video.videoWidth;
          overlay.height = video.videoHeight;
          const ctx = overlay.getContext("2d");
          if (ctx) {
            ctx.clearRect(0, 0, overlay.width, overlay.height);
            for (const f of faces) {
              const mx = video.videoWidth - f.x - f.width;
              ctx.strokeStyle = faces.length === 1 ? "#10B981" : "#F59E0B";
              ctx.lineWidth = 2.5;
              ctx.strokeRect(mx, f.y, f.width, f.height);
            }
          }
        }

        if (faces.length !== 1) {
          setStatusMessage(
            faces.length === 0
              ? "No face detected. Move closer and ensure even lighting."
              : "Multiple faces detected. Keep only one person in frame."
          );
          return;
        }

        const face = faces[0];
        if (face.score < 0.55 || face.width < 80) {
          setStatusMessage(
            "Move slightly closer and keep your face steady for a sharper capture"
          );
          return;
        }
        const thumbnail = cropFaceTo224DataUrl(video, face);
        if (!thumbnail) return;

        setDrafts((prev) => {
          if (prev.length >= target) {
            setCapturing(false);
            return prev;
          }
          const poseIdx = Math.min(
            POSE_GUIDE.length - 1,
            Math.floor((prev.length / Math.max(1, target)) * POSE_GUIDE.length)
          );
          const next = [
            ...prev,
            {
              descriptor: Array.from(face.descriptor),
              thumbnail,
              poseLabel: POSE_GUIDE[poseIdx] ?? "Front",
            },
          ];
          if (next.length >= target) {
            setCapturing(false);
            setStatusMessage(`Captured ${next.length}/${target} samples. Ready to save dataset.`);
          } else {
            setStatusMessage(`Captured ${next.length}/${target} face crops.`);
          }
          return next;
        });
      } catch (err) {
        setStatusMessage(
          err instanceof Error ? err.message : "Frame capture failed."
        );
      } finally {
        busyRef.current = false;
      }
    }, 340);

    return () => {
      if (captureTimerRef.current !== null) {
        window.clearInterval(captureTimerRef.current);
        captureTimerRef.current = null;
      }
    };
  }, [capturing, cameraActive, detector, tinyInputSize, target]);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setStatusMessage(null);
    const ok = await ensureModels();
    if (!ok) return;

    let added = 0;
    let skipped = 0;

    for (const file of Array.from(files).slice(0, 50)) {
      if (!file.type.startsWith("image/")) {
        skipped += 1;
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Invalid image file."));
        el.src = dataUrl;
      });

      const faces = await detectFacesWithDescriptors(img, detector, tinyInputSize);
      if (faces.length === 0) {
        skipped += 1;
        continue;
      }
      // Pick the largest detected face from the uploaded photo
      const primary = faces.reduce((best, cur) =>
        cur.width * cur.height > best.width * best.height ? cur : best
      );
      const thumbnail = cropFaceTo224DataUrl(img, primary);
      if (!thumbnail) {
        skipped += 1;
        continue;
      }
      setDrafts((prev) => [
        ...prev,
        {
          descriptor: Array.from(primary.descriptor),
          thumbnail,
          poseLabel: "Uploaded photo",
        },
      ]);
      added += 1;
    }

    setStatusMessage(
      `Processed ${added} face sample${added === 1 ? "" : "s"}${
        skipped > 0 ? ` (${skipped} skipped — no face detected).` : "."
      }`
    );
  };

  const handleSave = async (mode: "replace" | "append") => {
    if (drafts.length === 0) return;
    setSaving(true);
    try {
      await onSaveSamples(student.id, drafts, mode);
      stopCamera();
      onToast(`Saved ${drafts.length} face samples for ${student.name}.`, "success");
      onClose();
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "Failed to save face dataset.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleClearExisting = async () => {
    try {
      await onClearSamples(student.id);
      onToast(`Cleared face dataset for ${student.name}.`, "info");
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "Failed to clear face dataset.",
        "error"
      );
    }
  };

  const progressPct = Math.min(100, Math.round((drafts.length / Math.max(1, target)) * 100));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="capture-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[92vh] rounded-2xl surface-card flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 hairline-b flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3
              id="capture-modal-title"
              className="text-[16px] font-medium text-[var(--text-primary)] truncate"
            >
              Enroll face dataset — {student.name}
            </h3>
            <p className="text-[12px] text-[var(--text-muted)] font-mono mt-0.5">
              {student.registration} · Roll {student.roll} · 224×224 crops + 128-D descriptors
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] cursor-pointer"
            aria-label="Close face capture modal"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Capture / Upload */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Segmented control matching awesome-design-mcp spec */}
              <div className="inline-flex p-1 rounded-xl surface-raised">
                <button
                  type="button"
                  onClick={() => setSourceMode("webcam")}
                  className={`px-3 py-1.5 text-[12px] rounded-lg transition-colors cursor-pointer ${
                    sourceMode === "webcam"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Webcam capture
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setSourceMode("upload");
                  }}
                  className={`px-3 py-1.5 text-[12px] rounded-lg transition-colors cursor-pointer ${
                    sourceMode === "upload"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Upload photos
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[12px]">
                <span className="text-[var(--text-muted)] mr-1">Target</span>
                {([20, 35, 50] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTarget(val)}
                    className={`px-2.5 py-1 rounded-lg font-mono text-[12px] tabular-nums transition-colors cursor-pointer ${
                      target === val
                        ? "bg-[var(--accent)] text-white font-medium"
                        : "surface-raised text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>

            {sourceMode === "webcam" ? (
              <div className="space-y-3">
                <div className="viewfinder-bracket">
                  <div className="viewfinder-bracket-bottom relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-slate-950 border border-[var(--border-hairline)]">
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
                    {!cameraActive ? (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6">
                        <Camera
                          className="w-8 h-8 text-slate-500 mb-3"
                          strokeWidth={1.5}
                        />
                        <div className="text-[14px] font-medium text-slate-200">
                          Webcam inactive
                        </div>
                        <p className="mt-1 text-[12px] text-slate-400 max-w-xs">
                          Start the camera to capture multi-angle face crops resized to 224×224, just like add_face.py.
                        </p>
                      </div>
                    ) : null}
                    {modelLoading ? (
                      <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-6 text-center">
                        <Loader2 className="w-6 h-6 text-[var(--accent)] animate-spin mb-3" />
                        <div className="text-[13px] font-medium text-white">
                          {modelLabel}
                        </div>
                        <div className="mt-3 w-52 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent)] transition-[width] duration-200"
                            style={{ width: `${modelProgress}%` }}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!cameraActive ? (
                    <button
                      type="button"
                      disabled={modelLoading}
                      onClick={() => startCamera()}
                      className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4" strokeWidth={1.5} />
                      <span>Start camera</span>
                    </button>
                  ) : !capturing ? (
                    <>
                      <button
                        type="button"
                        disabled={drafts.length >= target}
                        onClick={() => setCapturing(true)}
                        className="h-9 px-4 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="w-4 h-4" strokeWidth={1.5} />
                        <span>Start capturing</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="h-9 px-3.5 rounded-lg surface-raised text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
                      >
                        Close camera
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCapturing(false)}
                      className="h-9 px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" strokeWidth={1.5} />
                      <span>Pause capture</span>
                    </button>
                  )}

                  {cameraActive ? (
                    <div className="ml-auto text-[12px] text-[var(--text-secondary)]">
                      Guide: <span className="text-[var(--text-primary)] font-medium">{currentPose}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="aspect-[4/3] rounded-xl border border-dashed border-[var(--border-hairline)] surface-raised flex flex-col items-center justify-center p-6 text-center">
                <ImagePlus className="w-8 h-8 text-[var(--text-muted)] mb-3" strokeWidth={1.5} />
                <div className="text-[14px] font-medium text-[var(--text-primary)]">
                  Upload clear front-facing photos
                </div>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)] max-w-sm">
                  Select one or more JPG/PNG images. Each photo is checked for a valid face and converted into a 128-D descriptor locally.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    void handleUploadFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={modelLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {modelLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ImagePlus className="w-4 h-4" strokeWidth={1.5} />
                  )}
                  <span>{modelLoading ? modelLabel : "Select images"}</span>
                </button>
              </div>
            )}

            {statusMessage ? (
              <p className="text-[12px] text-[var(--text-secondary)] bg-[var(--bg-raised)] px-3 py-2 rounded-lg border border-[var(--border-hairline)]">
                {statusMessage}
              </p>
            ) : null}
          </div>

          {/* Right: Progress & Thumbnails */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="p-4 rounded-xl surface-raised space-y-2.5">
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-[var(--text-primary)]">
                  Capture progress
                </span>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {drafts.length} / {target}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-[width] duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[12px] text-[var(--text-muted)]">
                20 multi-angle photos (4 per pose) are captured by default for higher accuracy; choose 50 to match the full Python dataset
              </p>
            </div>

            {existingSamples.length > 0 ? (
              <div className="p-3.5 rounded-xl surface-card flex items-center justify-between gap-2 text-[12px]">
                <span className="text-[var(--text-secondary)]">
                  Existing saved samples:{" "}
                  <span className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
                    {existingSamples.length}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleClearExisting}
                  className="inline-flex items-center gap-1 text-[var(--status-absent)] hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Clear saved</span>
                </button>
              </div>
            ) : null}

            <div className="flex-1 min-h-[180px] rounded-xl surface-card p-3 flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Captured crops
                </span>
                {drafts.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setDrafts([])}
                    className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Reset batch
                  </button>
                ) : null}
              </div>

              {drafts.length === 0 ? (
                <div className="flex-1 rounded-lg border border-dashed border-[var(--border-hairline)] flex items-center justify-center text-[12px] text-[var(--text-muted)] p-4 text-center">
                  Valid 224×224 face thumbnails appear here as they are captured.
                </div>
              ) : (
                <div className="grid grid-cols-5 gap-1.5 max-h-[220px] overflow-y-auto pr-1">
                  {drafts.map((sample, idx) => (
                    <div
                      key={`${sample.poseLabel}-${idx}`}
                      className="aspect-square rounded-md overflow-hidden border border-[var(--border-hairline)] bg-slate-900"
                    >
                      <img
                        src={sample.thumbnail}
                        alt={`Face sample ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 hairline-t flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-sidebar)]">
          <p className="text-[12px] text-[var(--text-muted)]">
            Stored locally in IndexedDB — camera frames never leave your browser.
          </p>
          <div className="flex items-center gap-2">
            {existingSamples.length > 0 && drafts.length > 0 ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave("append")}
                className="h-9 px-3.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              >
                Append ({drafts.length})
              </button>
            ) : null}
            <button
              type="button"
              disabled={saving || drafts.length === 0}
              onClick={() => handleSave("replace")}
              className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" strokeWidth={1.75} />
              )}
              <span>
                {existingSamples.length > 0 ? "Replace & save dataset" : "Save face dataset"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

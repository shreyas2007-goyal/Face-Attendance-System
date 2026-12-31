import type {
  DetectedFaceBox,
  DetectorBackend,
  EnrolledProfile,
  FaceSample,
  MatchResult,
  Student,
  TinyInputSize,
} from "@/types/attendance";

type FaceApiModule = typeof import("@vladmandic/face-api");

let faceApiRef: FaceApiModule | null = null;
let loadPromise: Promise<FaceApiModule> | null = null;
const loadedDetectors = new Set<DetectorBackend>();

export async function loadFaceModels(
  detector: DetectorBackend = "tiny",
  onProgress?: (label: string, percent: number) => void
): Promise<void> {
  if (!faceApiRef) {
    onProgress?.("Initializing WebGL neural runtime", 15);
    if (!loadPromise) {
      loadPromise = import("@vladmandic/face-api").then((mod) => {
        faceApiRef = mod;
        return mod;
      });
    }
    await loadPromise;
  }

  const faceapi = faceApiRef!;

  if (detector === "tiny" && !loadedDetectors.has("tiny")) {
    onProgress?.("Loading TinyFaceDetector model", 35);
    await faceapi.nets.tinyFaceDetector.loadFromUri("/models");
    loadedDetectors.add("tiny");
  }

  if (detector === "ssd" && !loadedDetectors.has("ssd")) {
    onProgress?.("Loading SSD MobileNetV1 detector", 35);
    await faceapi.nets.ssdMobilenetv1.loadFromUri("/models");
    loadedDetectors.add("ssd");
  }

  if (!faceapi.nets.faceLandmark68Net.isLoaded) {
    onProgress?.("Loading 68-point facial landmark network", 65);
    await faceapi.nets.faceLandmark68Net.loadFromUri("/models");
  }

  if (!faceapi.nets.faceRecognitionNet.isLoaded) {
    onProgress?.("Loading 128-D face descriptor network", 85);
    await faceapi.nets.faceRecognitionNet.loadFromUri("/models");
  }

  onProgress?.("Recognition engine ready", 100);
}

export function areModelsReady(detector: DetectorBackend): boolean {
  if (!faceApiRef) return false;
  return (
    loadedDetectors.has(detector) &&
    faceApiRef.nets.faceLandmark68Net.isLoaded &&
    faceApiRef.nets.faceRecognitionNet.isLoaded
  );
}

export async function detectFacesWithDescriptors(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  detector: DetectorBackend = "tiny",
  tinyInputSize: TinyInputSize = 320
): Promise<DetectedFaceBox[]> {
  if (!faceApiRef || !areModelsReady(detector)) {
    await loadFaceModels(detector);
  }
  const faceapi = faceApiRef!;

  const options =
    detector === "ssd"
      ? new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 })
      : new faceapi.TinyFaceDetectorOptions({
          inputSize: tinyInputSize,
          scoreThreshold: 0.45,
        });

  const results = await faceapi
    .detectAllFaces(input, options)
    .withFaceLandmarks()
    .withFaceDescriptors();

  return results.map((det) => ({
    x: det.detection.box.x,
    y: det.detection.box.y,
    width: det.detection.box.width,
    height: det.detection.box.height,
    score: det.detection.score,
    landmarks: det.landmarks.positions.map((pt) => ({ x: pt.x, y: pt.y })),
    descriptor: det.descriptor,
  }));
}

export function euclideanDistance(a: Float32Array | number[], b: Float32Array | number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function computeCentroid(descriptors: number[][]): Float32Array {
  const centroid = new Float32Array(128);
  if (descriptors.length === 0) return centroid;
  for (const desc of descriptors) {
    for (let i = 0; i < 128; i++) {
      centroid[i] += desc[i] ?? 0;
    }
  }
  const inv = 1 / descriptors.length;
  for (let i = 0; i < 128; i++) {
    centroid[i] *= inv;
  }
  return centroid;
}

export function buildEnrolledProfiles(
  students: Student[],
  samples: FaceSample[],
  activeClassId?: string,
  matchOnlyActiveClass?: boolean
): EnrolledProfile[] {
  const allowedStudents =
    matchOnlyActiveClass && activeClassId
      ? students.filter((s) => Array.isArray(s.classIds) && s.classIds.includes(activeClassId))
      : students;

  const grouped = new Map<string, FaceSample[]>();
  for (const sample of samples) {
    const list = grouped.get(sample.studentId);
    if (list) list.push(sample);
    else grouped.set(sample.studentId, [sample]);
  }

  const profiles: EnrolledProfile[] = [];
  for (const student of allowedStudents) {
    const studentSamples = grouped.get(student.id);
    if (!studentSamples || studentSamples.length === 0) continue;
    const centroid = computeCentroid(studentSamples.map((s) => s.descriptor));
    profiles.push({
      student,
      samples: studentSamples,
      centroid,
    });
  }
  return profiles;
}

export function matchDescriptor(
  descriptor: Float32Array,
  profiles: EnrolledProfile[],
  threshold: number
): MatchResult {
  if (profiles.length === 0) {
    return {
      matched: false,
      student: null,
      distance: 1,
      confidence: 0,
      label: "Unknown Face",
    };
  }

  let bestStudent: Student | null = null;
  let bestScoreDistance = Number.POSITIVE_INFINITY;

  for (const profile of profiles) {
    const centroidDist = euclideanDistance(descriptor, profile.centroid);
    let minSampleDist = Number.POSITIVE_INFINITY;
    for (const sample of profile.samples) {
      const dist = euclideanDistance(descriptor, sample.descriptor);
      if (dist < minSampleDist) minSampleDist = dist;
    }
    const combined =
      profile.samples.length >= 3
        ? centroidDist * 0.55 + minSampleDist * 0.45
        : minSampleDist;

    if (combined < bestScoreDistance) {
      bestScoreDistance = combined;
      bestStudent = profile.student;
    }
  }

  const confidence = Math.max(0, Math.min(100, Math.round((1 - bestScoreDistance / 1.1) * 100)));

  if (bestStudent && bestScoreDistance <= threshold) {
    return {
      matched: true,
      student: bestStudent,
      distance: bestScoreDistance,
      confidence,
      label: bestStudent.name,
    };
  }

  return {
    matched: false,
    student: null,
    distance: bestScoreDistance,
    confidence,
    label: "Unknown Face",
  };
}

export function cropFaceTo224DataUrl(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  box: { x: number; y: number; width: number; height: number }
): string {
  const srcWidth =
    source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const srcHeight =
    source instanceof HTMLVideoElement ? source.videoHeight : source.height;

  const pad = Math.min(box.width, box.height) * 0.16;
  const sx = Math.max(0, Math.floor(box.x - pad));
  const sy = Math.max(0, Math.floor(box.y - pad));
  const sw = Math.min(srcWidth - sx, Math.ceil(box.width + pad * 2));
  const sh = Math.min(srcHeight - sy, Math.ceil(box.height + pad * 2));

  const canvas = document.createElement("canvas");
  canvas.width = 224;
  canvas.height = 224;
  const ctx = canvas.getContext("2d");
  if (!ctx || sw <= 0 || sh <= 0) return "";

  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, 224, 224);
  return canvas.toDataURL("image/jpeg", 0.72);
}

export function drawDetectionOverlay(
  canvas: HTMLCanvasElement,
  sourceWidth: number,
  sourceHeight: number,
  detections: Array<{ box: DetectedFaceBox; match: MatchResult }>,
  options: {
    mirror?: boolean;
    showLandmarks?: boolean;
    hideUnknownLabel?: boolean;
    projectorMode?: boolean;
  } = {}
) {
  canvas.width = sourceWidth;
  canvas.height = sourceHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, sourceWidth, sourceHeight);

  const mirror = Boolean(options.mirror);

  for (const { box, match } of detections) {
    if (!match.matched && options.hideUnknownLabel && options.projectorMode) {
      continue;
    }
    const color = match.matched ? "#22C55E" : "#EF4444";
    const x = mirror ? sourceWidth - box.x - box.width : box.x;
    const y = box.y;
    const w = box.width;
    const h = box.height;

    ctx.strokeStyle = match.matched
      ? "rgba(34, 197, 94, 0.55)"
      : "rgba(239, 68, 68, 0.55)";
    ctx.lineWidth = Math.max(1.5, Math.round(sourceWidth / 440));
    ctx.strokeRect(x, y, w, h);

    // Signature optical corner brackets
    const corner = Math.max(16, Math.min(34, w * 0.18));
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(3, Math.round(sourceWidth / (options.projectorMode ? 200 : 240)));
    ctx.beginPath();
    ctx.moveTo(x, y + corner);
    ctx.lineTo(x, y);
    ctx.lineTo(x + corner, y);
    ctx.moveTo(x + w - corner, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + corner);
    ctx.moveTo(x + w, y + h - corner);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w - corner, y + h);
    ctx.moveTo(x + corner, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + h - corner);
    ctx.stroke();

    if (options.showLandmarks && box.landmarks.length > 0) {
      ctx.fillStyle = match.matched
        ? "rgba(34, 197, 94, 0.9)"
        : "rgba(239, 68, 68, 0.85)";
      for (const pt of box.landmarks) {
        const lx = mirror ? sourceWidth - pt.x : pt.x;
        ctx.beginPath();
        ctx.arc(lx, pt.y, Math.max(1.8, sourceWidth / 400), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const fontSize = Math.max(
      14,
      Math.round(sourceWidth / (options.projectorMode ? 36 : 48))
    );
    ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
    const tagText = match.matched
      ? `${match.label}  ${match.confidence}%`
      : "Unknown Face";
    const textWidth = ctx.measureText(tagText).width;
    const padX = options.projectorMode ? 14 : 10;
    const tagH = fontSize + (options.projectorMode ? 16 : 12);
    const tagW = textWidth + padX * 2;
    const tagX = Math.max(4, Math.min(sourceWidth - tagW - 4, x));
    const tagY = y > tagH + 6 ? y - tagH - 4 : y + 4;

    ctx.fillStyle = match.matched
      ? "rgba(20, 83, 45, 0.94)"
      : "rgba(153, 27, 27, 0.94)";
    ctx.beginPath();
    ctx.roundRect(tagX, tagY, tagW, tagH, 6);
    ctx.fill();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, tagX + padX, tagY + tagH / 2 + 0.5);
  }
}

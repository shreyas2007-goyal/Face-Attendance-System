# Face Attendance System Recognizer — Web UI

Production web interface for the Python **Face Attendance System** (`shreyas2007-goyal/Face-Attendance-System`), built with Next.js App Router, TypeScript, Tailwind CSS v4, Recharts, Lucide icons, and `@vladmandic/face-api`.

## Features

- **Overview Dashboard**: Live KPI cards (`Total students`, `Present today`, `Absent today`, `Late today`), 7-day stacked attendance chart, recent check-ins feed, and optional sample cohort loader.
- **Live Face Recognition**: Real-time webcam detection and photo-upload testing powered by browser-side neural networks (`TinyFaceDetector` / `SSD MobileNetV1`, 68-point facial landmarks, and 128-D face descriptors). Green brackets identify registered students; red brackets flag unknown faces.
- **Students & Face Enrollment**: Full 7-field registration schema (`name`, `registration`, `department`, `branch`, `section`, `batch`, `roll`) with unique registration validation, search, filter chips, and a multi-angle **224x224** face dataset capture studio (`10`, `25`, or `50` samples).
- **Attendance Records & CSV Export**: Closing-time cutoff rule (`<= closingTime` = `Present`, `> closingTime` = `Late`), duplicate prevention per `(studentName, attendanceDate)`, manual mark fallback, date/status filters, and formula-safe CSV export (`Student Name,Date,Time,Status`).
- **Privacy & Local Persistence**: Models are self-hosted in `public/models/`. Camera frames, cropped thumbnails, 128-D descriptors, and attendance records persist locally in IndexedDB with JSON backup/restore.

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run typecheck
npm run build
npm run start
```

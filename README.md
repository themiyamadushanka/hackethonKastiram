# 🛡️ PulseShield — Autonomous In-Car Medical & 1990 Emergency Response OS

![React](https://img.shields.io/badge/React_18-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)
![Google Gemini](https://img.shields.io/badge/Google_Gemini_AI-4285F4?style=for-the-badge&logo=google&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase_Firestore-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)
![MediaPipe](https://img.shields.io/badge/MediaPipe_Edge_CV-0097A7?style=for-the-badge&logo=google&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)

**PulseShield** is a real-time, 3-module autonomous road safety and public emergency dispatch ecosystem built for **Government Digitalisation (1990 Suwa Seriya Integration)**. Combining privacy-first edge computer vision, a 10-second false-alarm verification shield, and **Google Gemini AI** clinical triage & fleet routing, PulseShield eliminates the fatal gap between an in-car medical emergency (fainting, cardiac arrest, severe microsleep) and ambulance dispatch.

---

## 🌐 Live Ecosystem & Repositories

| Module | Role | Live Link / Download | Source Repository |
| :--- | :--- | :--- | :--- |
| **1. Driver Webapp (HUD & Citizen OS)** | In-car webcam/mobile monitoring, 10s voice verification, Medical ID & Bystander First-Aid Mode | [pulseshield-xi.vercel.app](https://pulseshield-xi.vercel.app/) | *Main Repo (`pulseshield`)* |
| **2. 1990 Control Room (Admin Console)** | Live emergency command center, multi-pin fleet map, Gemini AI ambulance allocator & ER triage | [pulseshieldadmin.vercel.app](https://pulseshieldadmin.vercel.app/) | [pulseshieldAdmin](https://github.com/themiyamadushanka/pulseshieldAdmin.git) |
| **3. Ambulance Driver Android App** | Suwa Seriya driver app with live GPS sharing, status toggle & turn-by-turn mission dispatch | [Download Android APK (Google Drive)](https://drive.google.com/file/d/1RX1kTkNb1KKBB8IjuuqI2P4cmkTZfhws/view?usp=drivesdk) | [pulseshielddriverapp](https://github.com/themiyamadushanka/pulseshielddriverapp.git) |

---

## 🚨 The Problem & 3-Stage Autonomous Solution

When a driver suffers a sudden medical emergency or loses consciousness behind the wheel, nobody is able to dial **1990**, share exact GPS coordinates, or alert paramedics to critical blood types and drug allergies.

**PulseShield closes this loop in 3 autonomous stages:**

1. **Stage 1 — Edge Fatigue & Unresponsiveness Detection (30 FPS):**
   MediaPipe Face Landmarker monitors eye closure (`eyeBlinkLeft` / `eyeBlinkRight`), yawning (`jawOpen`), and head pitch locally in the browser. Zero video ever leaves the vehicle unless an emergency is confirmed.
2. **Stage 2 — 10-Second False-Alarm Shield:**
   If the driver's eyes stay closed or head drops for more than 3 seconds, a full-screen frosted-glass countdown triggers with an audible alarm and voice prompt (*"Are you okay? Tap cancel or sit up"*). Sitting upright or tapping cancel aborts immediately—preventing false dispatches.
3. **Stage 3 — Zero-Second Dispatch & Bystander Mode:**
   If the countdown reaches `0`:
   * Captures a compressed cabin snapshot, locks live GPS, and invokes **Google Gemini AI** to generate a concise **ER Triage Brief** combining driver telemetry and stored Medical ID (`bloodType`, `allergies`, `conditions`).
   * Streams a `CRITICAL` incident in real time via **Cloud Firestore** to the **1990 Control Room**.
   * **Gemini AI Smart Allocator** evaluates all `FREE` ambulances on the fleet map, recommends the fastest unit with ETA, and enables 1-click dispatch—triggering an instant mission pop-up on the **Ambulance Driver Android App** while switching the car screen to **Bystander First-Aid Mode** with live ambulance ETA.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    A["Driver Webapp / Mobile HUD<br/>MediaPipe 30 FPS + 10s Shield"] -->|"Stage 3: CRITICAL Alert<br/>GPS + Snapshot + Medical ID"| B[("Firebase Firestore<br/>Real-Time Sync")]
    B -->|"Live Incident Stream"| C["1990 Control Room Console<br/>Fleet Map + Gemini AI Allocator"]
    D["Ambulance Android App<br/>Live GPS + Free/In-Trip Toggle"] <-->|"Real-Time Telemetry &<br/>Mission Allocation"| B
    C -->|"1-Click Allocate + ETA"| B
    B -->|"Live Ambulance ETA &<br/>Bystander First-Aid Mode"| A
```

---

## ✨ Key Features by Module

### 1. Driver Webapp ([pulseshield-xi.vercel.app](https://pulseshield-xi.vercel.app/))
* **Apple Light-Mode Glassmorphism HUD:** High-contrast, low-distraction interface with Screen Wake Lock enabled.
* **Privacy-First Edge Vision:** All MediaPipe facial landmark inference runs client-side at 30 FPS.
* **Citizen Medical ID:** Cloud-synced Blood Type, Allergies, Medical Conditions, and Emergency Contact.
* **Bystander First-Aid Mode:** Transforms the screen into a responder-ready emergency card with 1-tap emergency contact dialing, voice-guided first-aid steps, and live ambulance ETA.

### 2. 1990 Control Room Admin Console ([pulseshieldadmin.vercel.app](https://pulseshieldadmin.vercel.app/))
* **Live Multi-Pin Fleet Map:** Real-time Leaflet map showing active `CRITICAL` emergencies alongside `FREE` (green) and `ON_TRIP` (blue) Suwa Seriya ambulances.
* **Gemini AI Nearest-Ambulance Recommender:** Evaluates Haversine distance and route context across available units to suggest the optimal ambulance and ETA.
* **1-Click Dispatch & ER Triage:** Pushes mission coordinates directly to the selected ambulance driver's Android app while displaying the cabin snapshot, Gemini clinical triage brief, and printable intake report.

### 3. Ambulance Driver Android App ([pulseshielddriverapp](https://github.com/themiyamadushanka/pulseshielddriverapp.git))
* **Google & Guest Driver Auth:** Rapid onboarding for Suwa Seriya fleet drivers.
* **Availability Control:** 1-tap toggle between `Free`, `In Trip`, and `Offline` with continuous GPS broadcasting.
* **Instant Mission Pop-Up:** Receives Control Room allocations with an audio alert, patient blood type, cabin photo, and 1-tap Google Maps turn-by-turn navigation.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend (Web & Admin)** | React 18, TypeScript, Vite, Tailwind CSS, Leaflet Maps |
| **Mobile (Ambulance App)** | Android (`pulseshielddriverapp`) |
| **Computer Vision** | MediaPipe Tasks Vision (`FaceLandmarker`) |
| **Generative AI** | Google Gemini API (`@google/genai`) — ER Clinical Triage & Smart Ambulance Allocation |
| **Backend & Real-Time Sync** | Firebase Authentication (Google Sign-In) & Cloud Firestore |
| **Hosting & Deployment** | Vercel (HTTPS Edge Deployment) |

---

## 🚀 Local Setup & Deployment

### 1. Clone the Repositories

```bash
# Main Driver Webapp
git clone [https://github.com/themiyamadushanka/pulseshield.git](https://github.com/themiyamadushanka/pulseshield.git)

# 1990 Control Room Admin Console
git clone [https://github.com/themiyamadushanka/pulseshieldAdmin.git](https://github.com/themiyamadushanka/pulseshieldAdmin.git)

# Ambulance Driver Android App
git clone [https://github.com/themiyamadushanka/pulseshielddriverapp.git](https://github.com/themiyamadushanka/pulseshielddriverapp.git)
```

### 2. Install Dependencies

Navigate into the web app directory (`pulseshield` or `pulseshieldAdmin`) and install packages:

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the project root:

```env
VITE_FIREBASE_API_KEY=your_firebase_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project_id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project_id.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_messaging_sender_id
VITE_FIREBASE_APP_ID=your_firebase_app_id
VITE_FIREBASE_DATABASE_ID=your_firestore_database_id
GEMINI_API_KEY=your_gemini_api_key
```

### 4. Run Locally

```bash
npm run dev
```

---

## 👨‍💻 Author & Team

Built by **Themiya Madushanka & Team OMIXELO** for **AI Kasthiram** (*Track 1: Government Digitalisation*).

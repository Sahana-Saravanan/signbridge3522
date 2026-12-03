# SignBridge

AI-powered real-time communication for Deaf and hearing users.

## Stack
- Frontend: React + Vite
- Backend: Node.js + Express + Socket.IO + MongoDB (Mongoose)
- AI service: Python + FastAPI
- WebRTC/Socket.IO signaling
- Whisper speech-to-text
- OpenCV and MediaPipe landmarks
- Optional isolated-ASL landmark classifier

## Repository layout
- `frontend/` React web application
- `backend/` REST APIs, JWT authentication, MongoDB conversations, and Socket.IO signaling
- `ai-service/` FastAPI speech/frame processing with Whisper, OpenCV, MediaPipe, and an optional isolated-sign model pipeline
- `docs/` architecture, API, and development notes

## Requirements
- Node.js 20+
- Python 3.10+
- MongoDB (local or MongoDB Atlas)
- Git (recommended)

## 1. Configure environment
Copy:
- `backend/.env.example` to `backend/.env`
- `frontend/.env.example` to `frontend/.env`
- `ai-service/.env.example` to `ai-service/.env`

Set your own values. Never commit `.env` files or real credentials.

## 2. Start backend
```bash
cd backend
npm install
npm run dev
```
Default API: `http://localhost:5000`
Health check: `http://localhost:5000/api/health`

## 3. Start AI service
```bash
cd ai-service
python -m venv .venv
# Windows PowerShell: .venv\\Scripts\\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
Health check: `http://localhost:8000/health`

## 4. Start frontend
```bash
cd frontend
npm install
npm run dev
```
Vite normally serves `http://localhost:5173`.

## Docker startup
```bash
docker compose config
docker compose build
docker compose up -d
```
Open `http://localhost:5173`.

- Backend: `http://localhost:5000/api/health`
- AI: `http://localhost:8000/health`
- MongoDB: `localhost:27017`

Use `docker compose logs -f`, `docker compose ps`, and `docker compose down`.
MongoDB data persists in the `signbridge-mongo` volume.

## Test
```bash
cd frontend && npm run build
cd ../backend && npm test
cd ../ai-service && .venv\Scripts\python.exe -m pytest -q tests/test_api.py
```

See [ASL_DATASETS.md](ASL_DATASETS.md), [DEPLOYMENT.md](DEPLOYMENT.md), [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md), and [TEST_REPORT.md](TEST_REPORT.md).

Final audit deliverables:
- [FINAL_PROJECT_AUDIT.md](FINAL_PROJECT_AUDIT.md)
- [FINAL_TEST_REPORT.md](FINAL_TEST_REPORT.md)
- [REQUIREMENT_TRACEABILITY.md](REQUIREMENT_TRACEABILITY.md)
- [FINAL_PENDING_ITEMS.md](FINAL_PENDING_ITEMS.md)

## ASL limitations
ASL Chat and calls display and speak stable predictions from a configured isolated-sign model using browser text-to-speech. Only signs represented in that model's trained vocabulary are supported. MediaPipe alone detects and extracts landmarks; it is not translation. A legally approved isolated-sign dataset and trained model are required. Continuous ASL sentence translation is not implemented.

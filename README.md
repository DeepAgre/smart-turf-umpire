# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
# Backend setup

The review backend runs the supplied YOLO ball detector and uses the bundled FFmpeg binary to extract and repair clips. Install and start it from the repository root:

```powershell
cd backend
python -m pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

YouTube match links use `yt-dlp` to fetch the range between the start and end timestamps entered in the Cameras page. The Review page shows the raw clip beside a model overlay with ball boxes and a detection trail. The backend needs internet access. Some live broadcasts block timestamp extraction. The included model detects the ball; wide and no-ball verdicts remain inconclusive until pitch calibration is available in this app.

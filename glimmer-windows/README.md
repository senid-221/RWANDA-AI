# Glimmer Windows Local Agent

This package brings the original Glimmer desktop-agent workflow into Rwanda AI for a Windows PC. It is based on the uploaded `HelloQoder-master/Glimmer/Glimmer-Web` implementation: screenshot capture, vision-model action selection, relative screen coordinates, action execution, step history, and repeated screenshot verification.

## Why this runs on Windows

A hosted Render process cannot control the keyboard, mouse, or screen of your personal PC. This agent runs locally on the Windows desktop that it is allowed to control. It currently uses the Gemini OpenAI-compatible endpoint directly from that PC; the API key remains in the local `.env` file and is never sent to the browser or committed to GitHub.

## Setup

1. Install Python 3.10 or newer on Windows.
2. Copy `.env.example` to `.env` and add your Gemini API key from Google AI Studio.
3. Sign in to Rwanda AI in your browser, open **Modules → Glimmer**, and generate a one-time pairing code.
4. Double-click `run_windows.bat`. The script installs dependencies and asks for your Rwanda AI app URL and the pairing code on first connection.
5. Keep the Windows terminal open. Submit tasks from the Glimmer panel in Rwanda AI; this PC receives and executes them. Use `Ctrl+C` to disconnect.

## Supported actions

- Screenshot-based UI understanding with Gemini Vision.
- Click, type, scroll, wait, and open a URL in the default browser.
- Repeated observe → decide → act → observe loop with bounded steps.
- Explicit local terminal approval before mouse clicks, drags, keyboard shortcuts, navigation, or form submission.
- PyAutoGUI failsafe: move the mouse to the top-left screen corner to abort.

## Safety

Keep the PC unlocked and watch the first runs. Do not ask the agent to enter passwords, payment details, or other secrets. Review any task that sends messages, submits forms, deletes data, or makes purchases. The local agent is not exposed as a public HTTP server.

## Current integration boundary

The dashboard pairing channel uses a one-time 8-character code (10-minute expiry), then issues a revocable device token stored only in this PC's `.env`. The PC makes outbound HTTPS polling requests; no inbound port is opened. Task results include action history and a final screenshot returned to the authenticated dashboard. Revoking the device in Rwanda AI invalidates its token.

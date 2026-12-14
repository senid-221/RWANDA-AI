# Glimmer Windows Local Agent

This package brings the original Glimmer desktop-agent workflow into Rwanda AI for a Windows PC. It is based on the uploaded `HelloQoder-master/Glimmer/Glimmer-Web` implementation: screenshot capture, vision-model action selection, relative screen coordinates, action execution, step history, and repeated screenshot verification.

## Why this runs on Windows

A hosted Render process cannot control the keyboard, mouse, or screen of your personal PC. This agent runs locally on the Windows desktop that it is allowed to control. It currently uses the Gemini OpenAI-compatible endpoint directly from that PC; the API key remains in the local `.env` file and is never sent to the browser or committed to GitHub.

## Setup

1. Install Python 3.10 or newer on Windows.
2. Copy `.env.example` to `.env` and add your Gemini API key from Google AI Studio.
3. Double-click `run_windows.bat`. The script creates a virtual environment, installs dependencies, and starts Glimmer.
4. Enter a task in the terminal. Type `quit` to exit or `reset` to clear the current task history.

## Supported actions

- Screenshot-based UI understanding with Gemini Vision.
- Click, type, scroll, wait, and open a URL in the default browser.
- Repeated observe → decide → act → observe loop with bounded steps.
- Explicit local terminal approval before mouse clicks, drags, keyboard shortcuts, navigation, or form submission.
- PyAutoGUI failsafe: move the mouse to the top-left screen corner to abort.

## Safety

Keep the PC unlocked and watch the first runs. Do not ask the agent to enter passwords, payment details, or other secrets. Review any task that sends messages, submits forms, deletes data, or makes purchases. The local agent is not exposed as a public HTTP server.

## Current integration boundary

This is the Windows execution runtime. It is not yet paired to the hosted Rwanda AI dashboard; the next integration step is an authenticated device-pairing channel so the dashboard can submit tasks and receive screenshots without exposing the local PC to the public internet.

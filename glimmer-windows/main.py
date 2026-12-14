"""Windows desktop runner for the source-based Glimmer observe/act loop."""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
import re
import time
import webbrowser
from dataclasses import dataclass
from typing import Any

import pyautogui
import pyperclip
from dotenv import load_dotenv
from openai import OpenAI
from PIL import Image

load_dotenv()
pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.12

SYSTEM_PROMPT = """You are GLIMMER, a Windows GUI automation agent driven by screenshots.
You receive a user goal, the current screenshot, and a short history of previous actions.
Return exactly one JSON object: {"thought":"brief observation","action_type":"CLICK|DOUBLE_CLICK|RIGHT_CLICK|DRAG|TYPE|KEY|SCROLL|WAIT|NAVIGATE|FINISH","params":{},"confidence":"HIGH|MEDIUM|LOW"}.
Coordinates use [0,1000] relative to the full screen. CLICK params: box_2d [x1,y1,x2,y2].
DOUBLE_CLICK and RIGHT_CLICK params: box_2d [x1,y1,x2,y2]. DRAG params: start_coordinate [x,y], end_coordinate [x,y]. KEY params: key_name (for example ctrl+c or enter). TYPE params: optional box_2d, text, submit boolean. SCROLL params: direction up/down and distance null/long.
WAIT params: seconds (1-10). NAVIGATE params: url. FINISH params: status success/failure and summary.
Never invent screen elements. Never ask the user to reveal passwords, API keys, payment card data, or other secrets. Do not perform purchases, financial transfers, account deletion, sending messages, or other consequential actions. If such an action is needed, stop and explain that the user must do it themselves. Before TYPE with submit=true, the local operator will be asked to approve.
Use short, factual thoughts. Do not reveal hidden chain-of-thought; provide only a concise action rationale.
"""

@dataclass
class ModelAction:
    thought: str
    action_type: str
    params: dict[str, Any]
    confidence: str = "MEDIUM"


class GlimmerWindowsAgent:
    def __init__(self, model: str, api_key: str, max_steps: int = 20):
        self.client = OpenAI(
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            api_key=api_key,
        )
        self.model = model
        self.max_steps = max(1, min(max_steps, 30))
        self.history: list[dict[str, Any]] = []

    @staticmethod
    def screenshot_data_url() -> str:
        image = pyautogui.screenshot()
        buffer = io.BytesIO()
        image.save(buffer, format="PNG")
        encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
        return "data:image/png;base64," + encoded

    def decide(self, goal: str) -> ModelAction:
        history_text = json.dumps(self.history[-12:], ensure_ascii=False)
        user_text = f"GOAL: {goal}\nHISTORY: {history_text}\nSCREENSHOT: attached."
        response = self.client.chat.completions.create(
            model=self.model,
            temperature=0.1,
            max_tokens=1200,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": [
                    {"type": "image_url", "image_url": {"url": self.screenshot_data_url()}},
                    {"type": "text", "text": user_text},
                ]},
            ],
        )
        raw = response.choices[0].message.content or "{}"
        data = json.loads(raw)
        action = str(data.get("action_type", "FINISH")).upper()
        if action not in {"CLICK", "DOUBLE_CLICK", "RIGHT_CLICK", "DRAG", "TYPE", "KEY", "SCROLL", "WAIT", "NAVIGATE", "FINISH"}:
            raise ValueError("Gemini returned an unsupported action.")
        params = data.get("params")
        if not isinstance(params, dict):
            raise ValueError("Gemini returned invalid action parameters.")
        return ModelAction(str(data.get("thought", ""))[:1000], action, params, str(data.get("confidence", "MEDIUM")))

    @staticmethod
    def _point_from_box(box: Any) -> tuple[int, int]:
        if not isinstance(box, list) or len(box) != 4 or not all(isinstance(v, (int, float)) for v in box):
            raise ValueError("Expected box_2d with four numeric coordinates.")
        x1, y1, x2, y2 = [max(0, min(1000, int(v))) for v in box]
        width, height = pyautogui.size()
        return int(((x1 + x2) / 2) * width / 1000), int(((y1 + y2) / 2) * height / 1000)

    @staticmethod
    def _point_from_coordinate(value: Any) -> tuple[int, int]:
        if not isinstance(value, list) or len(value) != 2 or not all(isinstance(v, (int, float)) for v in value):
            raise ValueError("Expected coordinate with two numeric values.")
        x, y = [max(0, min(1000, int(v))) for v in value]
        width, height = pyautogui.size()
        return int(x * width / 1000), int(y * height / 1000)

    @staticmethod
    def _approve(description: str) -> bool:
        answer = input(f"\\nLocal approval required: {description}\\nType YES to continue: ")
        return answer.strip() == "YES"

    def execute(self, action: ModelAction) -> tuple[bool, str]:
        p = action.params
        if action.action_type in {"CLICK", "DOUBLE_CLICK", "RIGHT_CLICK"}:
            x, y = self._point_from_box(p.get("box_2d"))
            if not self._approve(f"{action.action_type} at screen position ({x}, {y})"):
                return False, "Mouse action cancelled by the local operator."
            if action.action_type == "DOUBLE_CLICK":
                pyautogui.doubleClick(x, y)
            elif action.action_type == "RIGHT_CLICK":
                pyautogui.rightClick(x, y)
            else:
                pyautogui.click(x, y)
            return False, f"{action.action_type} executed at ({x}, {y})."
        if action.action_type == "DRAG":
            start = self._point_from_coordinate(p.get("start_coordinate"))
            end = self._point_from_coordinate(p.get("end_coordinate"))
            if not self._approve(f"DRAG from {start} to {end}"):
                return False, "Drag cancelled by the local operator."
            pyautogui.moveTo(*start)
            pyautogui.dragTo(*end, duration=0.5, button="left")
            return False, "Drag executed."
        if action.action_type == "TYPE":
            text = p.get("text", "")
            if not isinstance(text, str) or len(text) > 4000:
                raise ValueError("Text action is invalid or too long.")
            box = p.get("box_2d")
            if box is not None:
                x, y = self._point_from_box(box)
                pyautogui.click(x, y)
            pyperclip.copy(text)
            pyautogui.hotkey("ctrl", "v")
            if bool(p.get("submit", False)):
                approval = input("Glimmer wants to press Enter and submit this form. Continue? Type YES: ").strip()
                if approval != "YES":
                    return False, "Submission cancelled by the local operator."
                pyautogui.press("enter")
            return False, "Text entered."
        if action.action_type == "KEY":
            key_name = p.get("key_name", "")
            if not isinstance(key_name, str) or not key_name or len(key_name) > 80:
                raise ValueError("Invalid key_name.")
            if not self._approve(f"Press key or shortcut: {key_name}"):
                return False, "Keyboard action cancelled by the local operator."
            keys = [part.strip().lower() for part in key_name.split("+")]
            allowed_keys = {"ctrl", "alt", "shift", "win", "enter", "tab", "esc", "escape", "space", "backspace", "delete", "home", "end", "up", "down", "left", "right", "pageup", "pagedown", "c", "v", "a", "s", "w", "f", "t", "r"}
            if any(key not in allowed_keys for key in keys):
                raise ValueError("Key shortcut contains an unsupported key.")
            if len(keys) == 1:
                pyautogui.press(keys[0])
            else:
                pyautogui.hotkey(*keys)
            return False, f"Pressed {key_name}."
        if action.action_type == "SCROLL":
            direction = p.get("direction", "down")
            if direction not in {"up", "down"}:
                raise ValueError("Scroll direction must be up or down.")
            amount = 10 if p.get("distance") == "long" else 3
            pyautogui.scroll(amount if direction == "up" else -amount)
            return False, f"Scrolled {direction}."
        if action.action_type == "WAIT":
            seconds = max(1, min(10, int(p.get("seconds", 2))))
            time.sleep(seconds)
            return False, f"Waited {seconds} seconds."
        if action.action_type == "NAVIGATE":
            url = p.get("url", "")
            if not isinstance(url, str) or len(url) > 2000:
                raise ValueError("Invalid URL.")
            if not re.match(r"^https?://", url, re.I):
                url = "https://" + url
            if not input(f"Glimmer wants to open {url}. Continue? Type YES: ").strip() == "YES":
                return False, "Navigation cancelled by the local operator."
            webbrowser.open(url)
            time.sleep(3)
            return False, "Opened URL in the default browser."
        if action.action_type == "FINISH":
            success = p.get("status", "success") == "success"
            return True, str(p.get("summary", "Task finished")) if success else "Stopped: " + str(p.get("summary", "Task could not be completed"))
        raise ValueError("Unsupported action.")

    def run(self, goal: str) -> str:
        self.history = []
        print("\nGLIMMER is active. Watch the desktop while it works.")
        for step in range(1, self.max_steps + 1):
            action = self.decide(goal)
            print(f"\nStep {step}/{self.max_steps} · {action.action_type} · confidence {action.confidence}")
            print(action.thought)
            finished, result = self.execute(action)
            self.history.append({"step": step, "action": action.action_type, "result": result})
            print(result)
            if finished:
                return result
        return f"Stopped after reaching the {self.max_steps}-step safety limit."


def main() -> None:
    parser = argparse.ArgumentParser(description="Glimmer Windows desktop agent")
    parser.add_argument("--interactive", "-i", action="store_true")
    parser.add_argument("--max-steps", type=int, default=int(os.getenv("GLIMMER_MAX_STEPS", "20")))
    args = parser.parse_args()
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        raise SystemExit("GEMINI_API_KEY is missing. Add it to glimmer-windows/.env.")
    model = os.getenv("GEMINI_MODEL", "gemini-3.8-flash")
    agent = GlimmerWindowsAgent(model, key, args.max_steps)
    if args.interactive:
        print("Glimmer Windows · type 'quit' to exit, 'reset' to clear history.")
        while True:
            goal = input("\nTask: ").strip()
            if goal.lower() in {"quit", "exit"}:
                break
            if goal.lower() == "reset":
                agent.history = []
                print("History cleared.")
                continue
            if goal:
                try:
                    print("\n" + agent.run(goal))
                except pyautogui.FailSafeException:
                    print("Emergency stop triggered (mouse moved to the top-left corner).")
                except Exception as exc:
                    print(f"Glimmer stopped: {exc}")
    else:
        goal = input("What should Glimmer do on this Windows PC? ").strip()
        if goal:
            print(agent.run(goal))


if __name__ == "__main__":
    main()

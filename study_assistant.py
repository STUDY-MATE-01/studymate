"""Study guidance, optional AI providers, and Wikipedia search."""

import html
import json
import os
import re
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def local_reply(question, history, context):
    """Ask a locally running Ollama model. Return None if it is unavailable."""
    messages = [
        {
            "role": "system",
            "content": (
                "You are StudyMate, a friendly college study assistant. Give clear, "
                "concise explanations and practical study suggestions. Say when "
                "you are unsure. You cannot browse the web. "
                f"The student's current study summary is: {context}"
            ),
        }
    ]
    for item in history[-6:]:
        if isinstance(item, dict) and item.get("role") in ("user", "assistant"):
            content = str(item.get("content", "")).strip()[:1500]
            if content:
                messages.append({"role": item["role"], "content": content})
    messages.append({"role": "user", "content": question})
    body = json.dumps({
        "model": os.environ.get("OLLAMA_MODEL", "llama3.2"),
        "messages": messages,
        "stream": False,
    }).encode("utf-8")
    request = Request(
        "http://127.0.0.1:11434/api/chat",
        data=body,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urlopen(request, timeout=90) as response:
            data = json.load(response)
        return data.get("message", {}).get("content", "").strip() or None
    except (URLError, TimeoutError, OSError, ValueError, AttributeError):
        return None


def study_tip(question, open_tasks, minutes_today, goal):
    """Provide useful guidance even without a local model."""
    words = question.lower()
    if any(word in words for word in ("plan", "schedule", "priority", "deadline", "task")):
        if open_tasks:
            task = open_tasks[0]
            return (
                f"Start with {task['title']} ({task['subject']}, {task['priority']} priority). "
                "Break it into a small first step, spend 25 minutes on it, then take a 5-minute break."
            )
        return "Add your upcoming tasks with deadlines and priorities. Pick one task, work for 25 minutes, then take a 5-minute break."
    if any(word in words for word in ("exam", "test", "revision", "revise")):
        return "List the topics on your exam, test yourself on each without looking at your notes, and revisit the ones you missed. Spread short reviews across several days."
    if any(word in words for word in ("focus", "distract", "pomodoro", "motivat")):
        return "Choose one small goal, silence notifications, and set a 25-minute focus timer. Take a 5-minute break before deciding what to work on next."
    if any(word in words for word in ("goal", "progress", "today", "productive")):
        remaining = max(0, goal - minutes_today)
        return f"You have logged {minutes_today} study minutes today, with {remaining} minutes left toward your daily goal. Plan one focused block next."
    return (
        "I can suggest a study plan, help with exam revision, or suggest ways to focus. "
        "For a factual explanation, try the Search web tab to find a relevant article. "
        "Connect a local Ollama model for more flexible AI answers."
    )


def search_wikipedia(query):
    """Return a short list of English Wikipedia articles for an explicit search."""
    params = urlencode({
        "action": "query",
        "list": "search",
        "srsearch": query,
        "srlimit": 5,
        "format": "json",
    })
    request = Request(
        f"https://en.wikipedia.org/w/api.php?{params}",
        headers={"User-Agent": "StudyMate/1.0 (college study planner)"},
    )
    with urlopen(request, timeout=12) as response:
        data = json.load(response)
    results = []
    for item in data.get("query", {}).get("search", []):
        snippet = html.unescape(re.sub(r"<[^>]+>", "", item.get("snippet", "")))
        results.append({
            "title": item["title"],
            "snippet": snippet,
            "url": f"https://en.wikipedia.org/?curid={int(item['pageid'])}",
        })
    return results

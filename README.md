# StudyMate

StudyMate is a college study planner built with Flask, SQLite, HTML, CSS and JavaScript. Students can manage tasks, run a Pomodoro timer, review study activity and ask for study suggestions.

## Run locally on Windows

Open the project folder in VS Code and run these commands in PowerShell, one at a time.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

Open http://127.0.0.1:5000 and create an account. Press `Ctrl+C` in the terminal to stop the server.

## Study assistant

Choose **Study assistant** in the sidebar for planning, revision and focus suggestions. Basic tips use your study records and work without an AI model.

For AI generated replies, install [Ollama](https://ollama.com/download), then run `ollama pull llama3.2`. Keep Ollama running on the computer that runs Flask. StudyMate connects to its local API at `127.0.0.1:11434`. Set `OLLAMA_MODEL` to use a different installed model.

The **Search web** tab searches English Wikipedia through the MediaWiki API and offers a Google search link. Search needs internet access. AI replies do not automatically browse the web.

Ollama runs locally without a paid AI API key. A hosted deployment needs a server with enough memory and disk space to run the model. Without Ollama, hosted users can still use basic tips and search. Hosting costs depend on your provider.

## Project files

- `app.py` contains Flask routes, authentication and database models.
- `study_assistant.py` contains local AI, study tips and Wikipedia search.
- `templates/` contains the HTML templates.
- `static/` contains CSS, JavaScript and the favicon.
- `requirements.txt` lists Python dependencies.

SQLite data is created in `instance/studymate.db` by default. Before deployment, set a private random `STUDYMATE_SECRET` in the server environment. Set `STUDYMATE_COOKIE_SECURE=1` when serving over HTTPS. Set `DATABASE_URL` to use another SQLAlchemy database URL. Use persistent storage for SQLite if your host has an ephemeral filesystem.

Keep databases, virtual environments and private environment settings out of Git. The `.env.example` file shows available settings. Set environment variables in your terminal or hosting dashboard before starting the app.

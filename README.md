# StudyMate

A small Flask and SQLite study planner. The project is split into route/model code, individual HTML templates, and separate CSS and JavaScript files so it is easy to follow and extend.

## Run locally

1. Create a virtual environment: `python -m venv .venv`
2. Activate it and install dependencies: `pip install -r requirements.txt`
3. Start the app: `python app.py`
4. Open `http://127.0.0.1:5000`

Set `STUDYMATE_SECRET` to a private random value before deploying. Set `STUDYMATE_COOKIE_SECURE=1` when serving over HTTPS, and set `DATABASE_URL` to choose a different SQLAlchemy database URL. SQLite data is stored in `instance/studymate.db` by default. Debug mode is off unless `FLASK_DEBUG=1` is set.

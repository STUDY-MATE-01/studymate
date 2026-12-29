"""StudyMate: a small, self-contained study planning application."""
from datetime import date, datetime, timedelta
import os
import json
import re
import secrets
import hmac

from flask import Flask, jsonify, redirect, render_template, request, session, url_for
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash
from urllib.error import URLError

from study_assistant import local_reply, search_wikipedia, study_tip

db = SQLAlchemy()


class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    daily_goal = db.Column(db.Integer, nullable=False, default=120)  # minutes
    tasks = db.relationship("Task", backref="owner", cascade="all, delete-orphan")
    sessions = db.relationship("StudySession", backref="owner", cascade="all, delete-orphan")


class Task(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False, index=True)
    title = db.Column(db.String(180), nullable=False)
    subject = db.Column(db.String(100), nullable=False)
    priority = db.Column(db.String(10), nullable=False, default="Medium")
    due_date = db.Column(db.Date, nullable=True)
    notes = db.Column(db.Text, nullable=False, default="")
    completed = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.now)


class StudySession(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False, index=True)
    subject = db.Column(db.String(100), nullable=False)
    duration_minutes = db.Column(db.Integer, nullable=False)
    session_type = db.Column(db.String(20), nullable=False, default="study")
    session_key = db.Column(db.String(80), nullable=False)
    completed_at = db.Column(db.DateTime, nullable=False, default=datetime.now)
    __table_args__ = (db.UniqueConstraint("user_id", "session_key", name="uq_user_session_key"),)


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.update(
        SECRET_KEY=os.environ.get("STUDYMATE_SECRET", "dev-" + secrets.token_hex(24)),
        SQLALCHEMY_DATABASE_URI=os.environ.get("DATABASE_URL", "sqlite:///studymate.db"),
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        MAX_CONTENT_LENGTH=1_000_000,
        PERMANENT_SESSION_LIFETIME=timedelta(days=30),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=os.environ.get("STUDYMATE_COOKIE_SECURE", "0") == "1",
    )
    if test_config:
        app.config.update(test_config)
    db.init_app(app)
    with app.app_context():
        db.create_all()

    def csrf_token():
        """Return the current session token, creating one when needed."""
        token = session.get("_csrf_token")
        if token is None:
            token = secrets.token_urlsafe(32)
            session["_csrf_token"] = token
        return token

    @app.context_processor
    def provide_template_helpers():
        return {"csrf_token": csrf_token}

    @app.before_request
    def protect_state_changes():
        if request.method not in {"POST", "PATCH", "PUT", "DELETE"}:
            return None

        expected = session.get("_csrf_token")
        supplied = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token")
        if expected and supplied and hmac.compare_digest(expected, supplied):
            return None

        message = "Your session has expired. Refresh the page and try again."
        if request.path.startswith("/api/"):
            return jsonify(error=message), 400
        return message, 400

    def current_user():
        uid = session.get("user_id")
        return db.session.get(User, uid) if uid else None

    def auth_required(fn):
        from functools import wraps

        @wraps(fn)
        def wrapped(*args, **kwargs):
            if not current_user():
                if request.path.startswith("/api/"):
                    return jsonify(error="Please sign in to continue."), 401
                return redirect(url_for("login"))
            return fn(*args, **kwargs)

        return wrapped

    def task_json(task):
        return {
            "id": task.id,
            "title": task.title,
            "subject": task.subject,
            "priority": task.priority,
            "due_date": task.due_date.isoformat() if task.due_date else "",
            "notes": task.notes,
            "completed": task.completed,
        }

    @app.get("/")
    def index():
        return redirect(url_for("dashboard") if current_user() else url_for("login"))

    @app.route("/login", methods=["GET", "POST"])
    def login():
        if current_user():
            return redirect(url_for("dashboard"))
        error = None
        if request.method == "POST":
            email = request.form.get("email", "").strip().lower()
            user = User.query.filter_by(email=email).first()
            if user and check_password_hash(user.password_hash, request.form.get("password", "")):
                session.clear()
                session["user_id"] = user.id
                session.permanent = request.form.get("remember") == "on"
                return redirect(url_for("dashboard"))
            error = "That email and password combination doesn’t match."
        return render_template("login.html", mode="login", error=error)

    @app.route("/register", methods=["GET", "POST"])
    def register():
        if current_user():
            return redirect(url_for("dashboard"))
        error = None
        if request.method == "POST":
            name = request.form.get("name", "").strip()
            email = request.form.get("email", "").strip().lower()
            password = request.form.get("password", "")
            if len(name) < 2 or len(name) > 100:
                error = "Please enter your name (2–100 characters)."
            elif not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
                error = "Enter a valid email address."
            elif User.query.filter_by(email=email).first():
                error = "An account with that email already exists."
            elif len(password) < 8:
                error = "Choose a password with at least 8 characters."
            elif password != request.form.get("confirm_password", ""):
                error = "Your passwords don’t match."
            else:
                user = User(name=name, email=email, password_hash=generate_password_hash(password))
                db.session.add(user)
                try:
                    db.session.commit()
                except IntegrityError:
                    db.session.rollback()
                    error = "An account with that email already exists."
                else:
                    session.clear()
                    session["user_id"] = user.id
                    return redirect(url_for("dashboard"))
        return render_template("register.html", mode="register", error=error)

    @app.post("/logout")
    def logout():
        session.clear()
        return redirect(url_for("login"))

    @app.get("/dashboard")
    @auth_required
    def dashboard():
        return render_template("app.html", page="dashboard", user=current_user())

    @app.get("/tasks")
    @auth_required
    def tasks_page():
        return render_template("app.html", page="tasks", user=current_user())

    @app.get("/timer")
    @auth_required
    def timer_page():
        return render_template("app.html", page="timer", user=current_user())

    @app.get("/analytics")
    @auth_required
    def analytics_page():
        return render_template("app.html", page="analytics", user=current_user())

    @app.get("/assistant")
    @auth_required
    def assistant_page():
        return render_template("app.html", page="assistant", user=current_user())

    @app.post("/api/assistant/chat")
    @auth_required
    def assistant_chat():
        data = request.get_json(silent=True) or {}
        question = str(data.get("question", "")).strip()[:1500]
        history = data.get("history", [])
        if not question or not isinstance(history, list):
            return jsonify(error="Enter a study question first."), 400

        user = current_user()
        tasks = Task.query.filter_by(user_id=user.id, completed=False).all()
        priority_order = {"High": 0, "Medium": 1, "Low": 2}
        tasks.sort(key=lambda task: (
            task.due_date or date.max, priority_order.get(task.priority, 1)
        ))
        open_tasks = [task_json(task) for task in tasks[:5]]
        minutes_today = db.session.query(
            func.coalesce(func.sum(StudySession.duration_minutes), 0)
        ).filter(
            StudySession.user_id == user.id,
            StudySession.session_type == "study",
            func.date(StudySession.completed_at) == date.today().isoformat(),
        ).scalar()
        context = json.dumps({
            "open_tasks": open_tasks,
            "study_minutes_today": minutes_today,
            "daily_goal_minutes": user.daily_goal,
        })
        reply = local_reply(question, history, context)
        if reply:
            return jsonify(reply=reply, mode="local_ai")
        return jsonify(
            reply=study_tip(question, open_tasks, minutes_today, user.daily_goal),
            mode="study_tips",
        )

    @app.post("/api/assistant/search")
    @auth_required
    def assistant_search():
        data = request.get_json(silent=True) or {}
        query = str(data.get("query", "")).strip()[:200]
        if not query:
            return jsonify(error="Enter a search term first."), 400
        try:
            return jsonify(results=search_wikipedia(query))
        except (URLError, TimeoutError, OSError, ValueError, KeyError):
            return jsonify(error="Wikipedia search is unavailable. Try the web search link."), 503

    @app.get("/api/dashboard")
    @auth_required
    def dashboard_data():
        user = current_user()
        today = date.today()
        sessions_today = StudySession.query.filter(
            StudySession.user_id == user.id,
            func.date(StudySession.completed_at) == today.isoformat(),
            StudySession.session_type == "study",
        ).all()
        done = Task.query.filter_by(user_id=user.id, completed=True).count()
        pending = Task.query.filter_by(user_id=user.id, completed=False).count()
        minutes_today = sum(s.duration_minutes for s in sessions_today)
        week_start = today - timedelta(days=today.weekday())
        week_end = week_start + timedelta(days=6)
        week_totals = (
            db.session.query(
                func.date(StudySession.completed_at),
                func.sum(StudySession.duration_minutes),
            )
            .filter(
                StudySession.user_id == user.id,
                func.date(StudySession.completed_at) >= week_start.isoformat(),
                func.date(StudySession.completed_at) <= week_end.isoformat(),
                StudySession.session_type == "study",
            )
            .group_by(func.date(StudySession.completed_at))
            .all()
        )
        minutes_by_day = {day: int(minutes) for day, minutes in week_totals}
        daily = [
            {
                "day": (week_start + timedelta(days=offset)).strftime("%a"),
                "minutes": minutes_by_day.get(
                    (week_start + timedelta(days=offset)).isoformat(), 0
                ),
            }
            for offset in range(7)
        ]
        distribution = (
            db.session.query(
                StudySession.subject,
                func.sum(StudySession.duration_minutes),
            )
            .filter(
                StudySession.user_id == user.id,
                StudySession.session_type == "study",
            )
            .group_by(StudySession.subject)
            .all()
        )
        recent = (
            StudySession.query.filter_by(user_id=user.id, session_type="study")
            .order_by(StudySession.completed_at.desc())
            .limit(5)
            .all()
        )
        upcoming = (
            Task.query.filter_by(user_id=user.id, completed=False)
            .filter(Task.due_date.isnot(None))
            .order_by(Task.due_date.asc())
            .limit(5)
            .all()
        )
        today_tasks = (
            Task.query.filter_by(user_id=user.id, completed=False)
            .filter((Task.due_date == today) | (Task.due_date.is_(None)))
            .order_by(Task.due_date.asc())
            .limit(5)
            .all()
        )
        streak = 0
        streak_start = today - timedelta(days=365)
        study_days = (
            db.session.query(func.date(StudySession.completed_at))
            .filter(
                StudySession.user_id == user.id,
                func.date(StudySession.completed_at) >= streak_start.isoformat(),
                StudySession.session_type == "study",
            )
            .distinct()
            .all()
        )
        study_days = {day for (day,) in study_days}
        for i in range(366):
            d = today - timedelta(days=i)
            if d.isoformat() not in study_days and i > 0:
                break
            if d.isoformat() in study_days:
                streak += 1
        suggestions = []
        if not minutes_today:
            suggestions.append("Start with one focused 25-minute session to build momentum.")
        elif minutes_today < user.daily_goal:
            suggestions.append(
                f"You’re {user.daily_goal - minutes_today} minutes from today’s study goal. Keep going!"
            )
        else:
            suggestions.append("Daily goal reached! Take a proper break and celebrate your progress.")

        if pending:
            suggestions.append(
                f"You have {pending} open task{'s' if pending != 1 else ''}. "
                "Pick the highest-priority one next."
            )
        if not suggestions:
            suggestions.append("Add a study task to give your next session a clear focus.")

        return jsonify(
            user=user.name,
            minutes_today=minutes_today,
            goal=user.daily_goal,
            completed=done,
            pending=pending,
            streak=streak,
            weekly=daily,
            subjects=[{"subject": subject, "minutes": int(minutes)} for subject, minutes in distribution],
            recent=[
                {
                    "subject": item.subject,
                    "minutes": item.duration_minutes,
                    "at": item.completed_at.strftime("%b %d · %I:%M %p"),
                }
                for item in recent
            ],
            upcoming=[task_json(task) for task in upcoming],
            today_tasks=[task_json(task) for task in today_tasks],
            suggestions=suggestions,
        )

    @app.get("/api/tasks")
    @auth_required
    def list_tasks():
        user = current_user()
        query = Task.query.filter_by(user_id=user.id)
        status = request.args.get("status", "all")
        if status == "open":
            query = query.filter_by(completed=False)
        if status == "completed":
            query = query.filter_by(completed=True)
        subject = request.args.get("subject", "")
        if subject:
            query = query.filter(Task.subject == subject)
        search = request.args.get("q", "").strip()
        if search:
            query = query.filter(
                db.or_(
                    Task.title.ilike(f"%{search}%"),
                    Task.subject.ilike(f"%{search}%"),
                )
            )
        rows = (
            query.order_by(
                Task.completed.asc(),
                Task.due_date.asc().nullslast(),
                Task.created_at.desc(),
            )
            .all()
        )
        subjects = [
            row[0]
            for row in db.session.query(Task.subject)
            .filter_by(user_id=user.id)
            .distinct()
            .all()
        ]
        return jsonify(tasks=[task_json(t) for t in rows], subjects=subjects)

    @app.post("/api/tasks")
    @auth_required
    def create_task():
        data = request.get_json(silent=True) or {}
        title, subject = str(data.get("title", "")).strip(), str(data.get("subject", "")).strip()
        priority = data.get("priority", "Medium")
        if not title or not subject:
            return jsonify(error="Task title and subject are required."), 400
        if len(title) > 180 or len(subject) > 100:
            return jsonify(error="Title or subject is too long."), 400
        if priority not in ("Low", "Medium", "High"):
            return jsonify(error="Choose a valid priority."), 400
        due = None
        if data.get("due_date"):
            try:
                due = date.fromisoformat(data["due_date"])
            except (ValueError, TypeError):
                return jsonify(error="Enter a valid due date."), 400

        task = Task(
            user_id=current_user().id,
            title=title,
            subject=subject,
            priority=priority,
            due_date=due,
            notes=str(data.get("notes", ""))[:2000],
        )
        db.session.add(task)
        db.session.commit()
        return jsonify(task=task_json(task)), 201

    @app.route("/api/tasks/<int:task_id>", methods=["PATCH", "DELETE"])
    @auth_required
    def update_task(task_id):
        task = Task.query.filter_by(id=task_id, user_id=current_user().id).first_or_404()
        if request.method == "DELETE":
            db.session.delete(task)
            db.session.commit()
            return jsonify(ok=True)
        data = request.get_json(silent=True) or {}
        if "completed" in data:
            task.completed = bool(data["completed"])
        if "title" in data:
            value = str(data["title"]).strip()
            if not value:
                return jsonify(error="Task title is required."), 400
            task.title = value[:180]
        if "subject" in data:
            value = str(data["subject"]).strip()
            if not value:
                return jsonify(error="Subject is required."), 400
            task.subject = value[:100]
        if "priority" in data:
            if data["priority"] not in ("Low", "Medium", "High"):
                return jsonify(error="Choose a valid priority."), 400
            task.priority = data["priority"]
        if "due_date" in data:
            try:
                task.due_date = date.fromisoformat(data["due_date"]) if data["due_date"] else None
            except (ValueError, TypeError):
                return jsonify(error="Enter a valid due date."), 400
        if "notes" in data:
            task.notes = str(data["notes"])[:2000]
        db.session.commit()
        return jsonify(task=task_json(task))

    @app.post("/api/sessions")
    @auth_required
    def save_session():
        data = request.get_json(silent=True) or {}
        key = str(data.get("session_key", ""))[:80]
        subject = str(data.get("subject", "")).strip()[:100]
        try:
            duration = int(data.get("duration_minutes", 0))
        except (ValueError, TypeError):
            duration = 0
        kind = data.get("session_type", "study")
        valid_types = ("study", "short_break", "long_break")
        if (
            not key
            or not subject
            or duration < 1
            or duration > 180
            or kind not in valid_types
        ):
            return jsonify(error="Session details are invalid."), 400
        existing = StudySession.query.filter_by(user_id=current_user().id, session_key=key).first()
        if existing:
            return jsonify(session={"id": existing.id}, duplicate=True), 200

        item = StudySession(
            user_id=current_user().id,
            subject=subject,
            duration_minutes=duration,
            session_type=kind,
            session_key=key,
        )
        db.session.add(item)
        try:
            db.session.commit()
        except Exception:
            db.session.rollback()
            existing = StudySession.query.filter_by(user_id=current_user().id, session_key=key).first()
            if existing:
                return jsonify(session={"id": existing.id}, duplicate=True), 200
            raise
        return jsonify(session={"id": item.id}, duplicate=False), 201

    @app.get("/api/analytics")
    @auth_required
    def analytics_data():
        user = current_user()
        today = date.today()
        start = today - timedelta(days=27)
        start_time = datetime.combine(start, datetime.min.time())
        end_time = datetime.combine(today + timedelta(days=1), datetime.min.time())

        daily_rows = (
            db.session.query(
                func.date(StudySession.completed_at),
                func.sum(StudySession.duration_minutes),
            )
            .filter(
                StudySession.user_id == user.id,
                StudySession.completed_at >= start_time,
                StudySession.completed_at < end_time,
                StudySession.session_type == "study",
            )
            .group_by(func.date(StudySession.completed_at))
            .all()
        )
        minutes_by_day = {day: int(minutes) for day, minutes in daily_rows}
        dates = [
            {
                "day": (start + timedelta(days=offset)).strftime("%b %d"),
                "minutes": minutes_by_day.get(
                    (start + timedelta(days=offset)).isoformat(), 0
                ),
            }
            for offset in range(28)
        ]

        subject_rows = (
            db.session.query(
                StudySession.subject,
                func.sum(StudySession.duration_minutes),
            )
            .filter(
                StudySession.user_id == user.id,
                StudySession.completed_at >= start_time,
                StudySession.completed_at < end_time,
                StudySession.session_type == "study",
            )
            .group_by(StudySession.subject)
            .all()
        )

        return jsonify(
            days=dates,
            subjects=[
                {"subject": subject, "minutes": int(minutes)}
                for subject, minutes in subject_rows
            ],
            total_minutes=sum(minutes_by_day.values()),
        )

    @app.errorhandler(404)
    def not_found(error):
        if request.path.startswith("/api/"):
            return jsonify(error="Not found."), 404
        return "Page not found", 404

    return app


app = create_app()
if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG") == "1")

window.lucide?.createIcons();

const page = window.STUDYMATE.page;
const colors = ['#4385f4', '#7066e9', '#32b38c', '#e9a73c', '#e4769c', '#54a9bd', '#8c72d8'];
const charts = [];
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': window.STUDYMATE.csrfToken,
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

function toast(message, isError = false) {
  const region = document.querySelector('#toast-region');
  const item = document.createElement('div');
  item.className = `toast${isError ? ' error' : ''}`;
  item.innerHTML = `<i data-lucide="${isError ? 'circle-alert' : 'circle-check'}"></i><span>${escapeHtml(message)}</span>`;
  region.append(item);
  window.lucide?.createIcons();
  setTimeout(() => item.remove(), 3600);
}

function emptyNote(text) { return `<p class="empty-note">${escapeHtml(text)}</p>`; }

function localDate(date) {
  if (!date) return 'No deadline';
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function setupShell() {
  document.querySelector('#today-label').textContent = new Date().toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric'
  });
  const savedTheme = localStorage.getItem('studymate-theme');
  if (savedTheme === 'dark') document.body.classList.add('theme-dark');
  document.querySelector('#theme-toggle').addEventListener('click', () => {
    document.body.classList.toggle('theme-dark');
    localStorage.setItem('studymate-theme', document.body.classList.contains('theme-dark') ? 'dark' : 'light');
    charts.forEach(applyChartTheme);
  });
  const sidebar = document.querySelector('#sidebar');
  const overlay = document.querySelector('#overlay');
  document.querySelector('#menu-button').addEventListener('click', () => {
    sidebar.classList.add('open'); overlay.classList.add('show');
  });
  overlay.addEventListener('click', () => { sidebar.classList.remove('open'); overlay.classList.remove('show'); });
}

function makeChart(canvas, config) {
  if (!canvas || !window.Chart) return null;
  const chart = new Chart(canvas, config);
  charts.push(chart);
  applyChartTheme(chart);
  return chart;
}

function applyChartTheme(chart) {
  const isDark = document.body.classList.contains('theme-dark');
  const textColor = isDark ? '#9db1ce' : '#91a0b3';
  const gridColor = isDark ? '#2a3f5c' : '#edf1f7';

  Object.values(chart.options.scales || {}).forEach(scale => {
    if (scale.ticks) scale.ticks.color = textColor;
    if (scale.grid && scale.grid.display !== false) scale.grid.color = gridColor;
  });

  chart.update('none');
}

async function loadDashboard() {
  const data = await api('/api/dashboard');
  document.querySelector('.page-heading .eyebrow').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long' }).toUpperCase() + ' · LET’S MAKE IT COUNT';
  document.querySelector('#stat-time').textContent = `${Math.floor(data.minutes_today / 60)}h ${data.minutes_today % 60}m`;
  document.querySelector('#stat-completed').textContent = data.completed;
  document.querySelector('#stat-pending').textContent = data.pending;
  const goalPercent = Math.min(100, Math.round(data.minutes_today / Math.max(1, data.goal) * 100));
  document.querySelector('#stat-goal').textContent = `${goalPercent}%`;
  document.querySelector('#goal-progress').style.width = `${goalPercent}%`;
  document.querySelector('#stat-streak').textContent = `${data.streak} ${data.streak === 1 ? 'day' : 'days'}`;

  makeChart(document.querySelector('#weekly-chart'), {
    type: 'bar', data: { labels: data.weekly.map(item => item.day), datasets: [{ data: data.weekly.map(item => item.minutes / 60),
      backgroundColor: data.weekly.map((_, i) => i === (new Date().getDay() + 6) % 7 ? '#397bf0' : '#9cbcf4'),
      hoverBackgroundColor: '#3478f6', borderRadius: 6, maxBarThickness: 35 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: item => `${item.parsed.y.toFixed(1)} hours` } } },
      scales: { x: { grid: { display: false }, border: { display: false }, ticks: { color: '#91a0b3', font: { size: 10 } } },
        y: { beginAtZero: true, grid: { color: '#edf1f7', drawTicks: false }, border: { display: false }, ticks: { color: '#9aa7b8', padding: 8, font: { size: 9 }, callback: value => `${value}h` } } } }
  });

  const subjectRows = data.subjects.filter(item => item.minutes > 0);
  const total = subjectRows.reduce((sum, item) => sum + item.minutes, 0);
  document.querySelector('#donut-center').innerHTML = `<strong>${(total / 60).toFixed(total >= 600 ? 0 : 1)}h</strong><small>focused</small>`;
  makeChart(document.querySelector('#subject-chart'), {
    type: 'doughnut', data: { labels: subjectRows.map(item => item.subject), datasets: [{ data: subjectRows.map(item => item.minutes), backgroundColor: subjectRows.map((_, i) => colors[i % colors.length]), borderWidth: 0, hoverOffset: 4 }] },
    options: { cutout: '75%', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: item => ` ${item.label}: ${item.raw} min` } } } }
  });
  document.querySelector('#subject-legend').innerHTML = subjectRows.length
    ? subjectRows.slice(0, 4).map((item, i) => `<span class="legend-item"><i class="legend-dot" style="background:${colors[i % colors.length]}"></i>${escapeHtml(item.subject)}</span>`).join('')
    : emptyNote('Your subject breakdown will appear after a focus session.');

  document.querySelector('#today-list').innerHTML = data.today_tasks.length ? data.today_tasks.slice(0, 4).map(task =>
    `<div class="compact-row"><span class="row-dot"><i data-lucide="book-open"></i></span><div class="compact-copy"><strong>${escapeHtml(task.title)}</strong><small>${escapeHtml(task.subject)}</small></div><span class="row-trailing">${escapeHtml(task.priority)}</span></div>`).join('') : emptyNote('Nothing on your focus list yet. Add a task to get started.');
  document.querySelector('#upcoming-list').innerHTML = data.upcoming.length ? data.upcoming.map(task =>
    `<div class="compact-row"><span class="row-dot"><i data-lucide="calendar-days"></i></span><div class="compact-copy"><strong>${escapeHtml(task.title)}</strong><small>${escapeHtml(task.subject)}</small></div><span class="row-trailing">${localDate(task.due_date)}</span></div>`).join('') : emptyNote('No deadlines on the horizon.');
  document.querySelector('#recent-list').innerHTML = data.recent.length ? data.recent.map(item =>
    `<div class="compact-row"><span class="row-dot"><i data-lucide="timer"></i></span><div class="compact-copy"><strong>${escapeHtml(item.subject)} focus</strong><small>${escapeHtml(item.at)}</small></div><span class="row-trailing">${item.minutes} min</span></div>`).join('') : emptyNote('Complete a focus session and it’ll show up here.');
  document.querySelector('#suggestion').textContent = data.suggestions[0];
  window.lucide?.createIcons();
}

async function loadTasks() {
  const params = new URLSearchParams({ status: document.querySelector('#task-status').value, subject: document.querySelector('#task-subject').value, q: document.querySelector('#task-search').value });
  const data = await api(`/api/tasks?${params}`);
  const subjectSelect = document.querySelector('#task-subject');
  const previous = subjectSelect.value;
  subjectSelect.innerHTML = '<option value="">All subjects</option>' + data.subjects.map(subject => `<option value="${escapeHtml(subject)}">${escapeHtml(subject)}</option>`).join('');
  if (data.subjects.includes(previous)) subjectSelect.value = previous;
  const list = document.querySelector('#task-list');
  list.innerHTML = data.tasks.length ? data.tasks.map(task => `<article class="task-item${task.completed ? ' is-done' : ''}" data-id="${task.id}">
    <button class="task-check" data-action="complete" aria-label="${task.completed ? 'Mark task as open' : 'Mark task as complete'}"><i data-lucide="check" width="14"></i></button>
    <div class="task-main"><h3>${escapeHtml(task.title)}</h3><div class="task-meta"><span class="tag">${escapeHtml(task.subject)}</span><span class="tag priority-${task.priority.toLowerCase()}">${escapeHtml(task.priority)} priority</span><span>${task.due_date ? `Due ${localDate(task.due_date)}` : 'No deadline'}</span></div></div>
    <div class="task-actions"><button class="icon-button" data-action="edit" aria-label="Edit task"><i data-lucide="pencil"></i></button><button class="icon-button" data-action="delete" aria-label="Delete task"><i data-lucide="trash-2"></i></button></div></article>`).join('') : emptyNote('No tasks found. Try adjusting your filters or add a new task.');
  const subjects = document.querySelector('#subject-options');
  if (subjects) subjects.innerHTML = data.subjects.map(subject => `<option value="${escapeHtml(subject)}">`).join('');
  window.lucide?.createIcons();
}

function setupTasks() {
  const dialog = document.querySelector('#task-dialog');
  const form = document.querySelector('#task-form');
  const fields = { id: '#task-id', title: '#task-title', subject: '#task-subject-input', priority: '#task-priority', due_date: '#task-due', notes: '#task-notes' };
  function openTask(task = null) {
    document.querySelector('#dialog-title').textContent = task ? 'Edit task' : 'Create a task';
    Object.entries(fields).forEach(([key, selector]) => { document.querySelector(selector).value = task?.[key] ?? (key === 'priority' ? 'Medium' : ''); });
    dialog.showModal();
  }
  document.querySelector('#new-task').addEventListener('click', () => openTask());
  document.querySelector('#dialog-close').addEventListener('click', () => dialog.close());
  document.querySelector('#dialog-cancel').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const id = document.querySelector('#task-id').value;
    const body = Object.fromEntries(Object.entries(fields).filter(([key]) => key !== 'id').map(([key, selector]) => [key, document.querySelector(selector).value]));
    try {
      await api(id ? `/api/tasks/${id}` : '/api/tasks', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      dialog.close(); await loadTasks(); toast(id ? 'Task updated.' : 'Task added to your list.');
    } catch (error) { toast(error.message, true); }
  });
  document.querySelector('#task-list').addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const card = button.closest('[data-id]');
    const id = card.dataset.id;
    try {
      if (button.dataset.action === 'delete') {
        if (!confirm('Delete this task? This can’t be undone.')) return;
        await api(`/api/tasks/${id}`, { method: 'DELETE' }); toast('Task deleted.');
      } else if (button.dataset.action === 'complete') {
        await api(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ completed: !card.classList.contains('is-done') }) });
        toast(card.classList.contains('is-done') ? 'Task moved back to in progress.' : 'Task completed. Nice work!');
      } else if (button.dataset.action === 'edit') {
        const task = (await api('/api/tasks')).tasks.find(item => String(item.id) === id);
        if (task) openTask(task);
        return;
      }
      await loadTasks();
    } catch (error) { toast(error.message, true); }
  });
  ['#task-status', '#task-subject'].forEach(selector => document.querySelector(selector).addEventListener('change', () => loadTasks().catch(error => toast(error.message, true))));
  let searchDelay;
  document.querySelector('#task-search').addEventListener('input', () => { clearTimeout(searchDelay); searchDelay = setTimeout(() => loadTasks().catch(error => toast(error.message, true)), 180); });
}

function setupTimer() {
  const length = 672;
  let mode = 'study';
  let duration = 25 * 60;
  let remaining = duration;
  let interval = null;
  let focusedSeconds = 0;
  let saved = false;
  let sessionKey = null;
  const time = document.querySelector('#timer-time');
  const start = document.querySelector('#timer-start');
  const pause = document.querySelector('#timer-pause');
  const progress = document.querySelector('#ring-progress');
  const status = document.querySelector('#timer-status');
  const subject = document.querySelector('#timer-subject');
  const update = () => {
    time.textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
    progress.style.strokeDasharray = length;
    progress.style.strokeDashoffset = length * (1 - remaining / duration);
    document.title = `${time.textContent} · StudyMate`;
  };
  const reset = () => {
    clearInterval(interval); interval = null; remaining = duration; focusedSeconds = 0; saved = false; sessionKey = null;
    start.disabled = false; pause.disabled = true; start.innerHTML = '<i data-lucide="play"></i> Start focus';
    status.textContent = 'Ready when you are'; update(); window.lucide?.createIcons();
  };
  async function complete() {
    clearInterval(interval); interval = null; remaining = 0; update(); saved = true;
    start.disabled = true; pause.disabled = true; status.textContent = 'Session complete — great work!';
    try {
      const subjectName = subject.value.trim() || (mode === 'study' ? 'General study' : 'Break');
      await api('/api/sessions', { method: 'POST', body: JSON.stringify({ session_key: sessionKey, subject: subjectName, duration_minutes: Math.max(1, Math.round(focusedSeconds / 60)), session_type: mode }) });
      toast(mode === 'study' ? `Focus session saved · ${subjectName}` : 'Break complete. Time to refocus!');
      if (page === 'dashboard') await loadDashboard();
      if (document.querySelector('#timer-today')) await updateTimerStats();
    } catch (error) { toast(`Session finished, but didn’t save: ${error.message}`, true); }
    if ('Notification' in window && Notification.permission === 'granted') new Notification('StudyMate timer', { body: mode === 'study' ? 'Focus session complete. Take a well-earned break!' : 'Your break is over. Ready to focus?' });
    else toast('Session complete! Take a moment to stretch.');
  }
  document.querySelectorAll('.timer-tab').forEach(tab => tab.addEventListener('click', () => {
    if (interval) return;
    document.querySelectorAll('.timer-tab').forEach(item => item.classList.remove('active'));
    tab.classList.add('active'); mode = tab.dataset.type; duration = Number(tab.dataset.minutes) * 60; remaining = duration;
    document.querySelector('#timer-caption').textContent = mode === 'study' ? 'TIME TO FOCUS' : 'TAKE A BREATHER';
    reset();
  }));
  start.addEventListener('click', () => {
    if (mode === 'study' && !subject.value.trim()) { subject.focus(); toast('Choose a subject before starting your focus session.', true); return; }
    if (Notification.permission === 'default' && 'Notification' in window) Notification.requestPermission();
    if (!sessionKey) sessionKey = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    status.textContent = mode === 'study' ? 'You’re in focus mode' : 'Enjoy your break';
    start.disabled = true; pause.disabled = false; start.innerHTML = '<i data-lucide="play"></i> In progress'; window.lucide?.createIcons();
    interval = setInterval(() => { remaining -= 1; focusedSeconds += 1; update(); if (remaining <= 0) complete(); }, 1000);
  });
  pause.addEventListener('click', () => { clearInterval(interval); interval = null; start.disabled = false; pause.disabled = true; status.textContent = 'Paused'; start.innerHTML = '<i data-lucide="play"></i> Resume'; window.lucide?.createIcons(); });
  document.querySelector('#timer-reset').addEventListener('click', reset);
  update(); updateTimerStats().catch(() => {});
}

async function updateTimerStats() {
  const data = await api('/api/dashboard');
  const metric = document.querySelector('#timer-today');
  if (metric) metric.textContent = `${Math.floor(data.minutes_today / 60)}h ${data.minutes_today % 60}m`;
  const options = document.querySelector('#subject-options');
  if (options) options.innerHTML = data.subjects.map(item => `<option value="${escapeHtml(item.subject)}">`).join('');
}

async function loadAnalytics() {
  const data = await api('/api/analytics');
  const totalHours = data.total_minutes / 60;
  document.querySelector('#analytics-total').textContent = `${totalHours.toFixed(totalHours >= 100 ? 0 : 1)}h`;
  document.querySelector('#analytics-subject-count').textContent = data.subjects.length;
  document.querySelector('#analytics-average').textContent = `${Math.round(data.total_minutes / 28)}m`;
  makeChart(document.querySelector('#analytics-chart'), {
    type: 'line', data: { labels: data.days.map(item => item.day), datasets: [{ data: data.days.map(item => item.minutes), borderColor: '#4385f4', backgroundColor: '#4385f41c', fill: true, tension: .35, pointRadius: 2, pointHoverRadius: 5, pointBackgroundColor: '#4385f4', borderWidth: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: item => `${item.parsed.y} minutes` } } }, scales: { x: { grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 8, color: '#91a0b3', font: { size: 9 } } }, y: { beginAtZero: true, grid: { color: '#edf1f7' }, border: { display: false }, ticks: { color: '#9aa7b8', font: { size: 9 } } } } }
  });
  const max = Math.max(1, ...data.subjects.map(item => item.minutes));
  document.querySelector('#analytics-subjects').innerHTML = data.subjects.length ? data.subjects.sort((a, b) => b.minutes - a.minutes).map(item =>
    `<div><div class="subject-bar-head"><strong>${escapeHtml(item.subject)}</strong><span>${item.minutes} min · ${(item.minutes / 60).toFixed(1)} h</span></div><div class="subject-bar-track"><span style="width:${item.minutes / max * 100}%"></span></div></div>`).join('') : emptyNote('Finish a study session to start building your analytics.');
}

setupShell();
if (page === 'dashboard') loadDashboard().catch(error => toast(error.message, true));
if (page === 'tasks') { setupTasks(); loadTasks().catch(error => toast(error.message, true)); }
if (page === 'timer') setupTimer();
if (page === 'analytics') loadAnalytics().catch(error => toast(error.message, true));

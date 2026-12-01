(() => {
  "use strict";

  const storageKey = "daily-dashboard-v1";
  const backupVersion = 1;
  const byId = (id) => document.getElementById(id);
  const dateLabel = byId("date-label");
  const greeting = byId("greeting");
  const focusInput = byId("focus-input");
  const taskForm = byId("task-form");
  const taskInput = byId("task-input");
  const taskList = byId("task-list");
  const taskEmpty = byId("task-empty");
  const taskCount = byId("task-count");
  const taskProgress = byId("task-progress");
  const noteInput = byId("note-input");
  const linkForm = byId("link-form");
  const linkLabel = byId("link-label");
  const linkUrl = byId("link-url");
  const linkList = byId("link-list");
  const linkEmpty = byId("link-empty");
  const exportButton = byId("export-button");
  const importInput = byId("import-input");
  const status = byId("status");
  const filterButtons = [...document.querySelectorAll("[data-filter]")];
  const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });
  const storageWarning = "Dashboard changes aren’t being saved in this browser. Download a backup before closing the page.";
  const invalidDataWarning = "Saved dashboard data could not be read and is still stored. Download a backup to keep your current changes.";

  let state = emptyState();
  let today = "";
  let filter = "all";
  let unsaved = false;
  let invalidSavedData = false;
  let statusTimeout;

  function emptyState() {
    return { version: backupVersion, focusByDate: {}, tasks: [], note: "", links: [] };
  }

  function dateKey(date) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  }

  function refreshDate() {
    const now = new Date();
    const key = dateKey(now);
    const hour = now.getHours();
    const salutation = hour < 12 ? "Good morning." : hour < 18 ? "Good afternoon." : "Good evening.";
    if (greeting.textContent !== salutation) greeting.textContent = salutation;
    if (key === today) return;

    today = key;
    dateLabel.textContent = dateFormatter.format(now);
    dateLabel.setAttribute("datetime", key);
    focusInput.value = state.focusByDate[key] || "";
  }

  function newId() {
    return globalThis.crypto?.randomUUID?.() ||
      `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function normalizeUrl(value) {
    const input = value.trim();
    if (!input || /^[/?#\\]/.test(input) || /[\u0000-\u001f\u007f]/.test(input)) return "";

    const explicitProtocol = /^https?:\/\//i.test(input);
    try {
      const url = new URL(explicitProtocol ? input : `https://${input}`);
      if (url.username || url.password || !url.hostname) return "";
      if (!explicitProtocol && !url.hostname.includes(".") && !url.hostname.includes(":") &&
          url.hostname !== "localhost") return "";
      return url.href;
    } catch {
      return "";
    }
  }

  function validId(value) {
    return typeof value === "string" && /^[a-z0-9_-]{1,100}$/i.test(value);
  }

  function validText(value) {
    return typeof value === "string" && value.trim() !== "";
  }

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }

  function parseBackup(json) {
    const data = JSON.parse(json);
    if (!data || data.version !== backupVersion ||
        !data.focusByDate || typeof data.focusByDate !== "object" || Array.isArray(data.focusByDate) ||
        !Array.isArray(data.tasks) || typeof data.note !== "string" || !Array.isArray(data.links)) {
      throw new Error("Invalid dashboard backup");
    }

    const restored = emptyState();
    for (const [date, focus] of Object.entries(data.focusByDate)) {
      if (!validDate(date) || typeof focus !== "string") throw new Error("Invalid daily focus");
      restored.focusByDate[date] = focus;
    }

    const taskIds = new Set();
    for (const task of data.tasks) {
      if (!task || !validId(task.id) || taskIds.has(task.id) ||
          !validText(task.text) || typeof task.done !== "boolean") {
        throw new Error("Invalid task");
      }
      taskIds.add(task.id);
      restored.tasks.push({ id: task.id, text: task.text, done: task.done });
    }

    const linkIds = new Set();
    for (const link of data.links) {
      if (!link || !validId(link.id) || linkIds.has(link.id) ||
          !validText(link.label) || !validText(link.url)) {
        throw new Error("Invalid quick link");
      }
      const url = normalizeUrl(link.url);
      if (!url) throw new Error("Invalid quick link URL");
      linkIds.add(link.id);
      restored.links.push({ id: link.id, label: link.label, url });
    }
    restored.note = data.note;
    return restored;
  }

  function announce(message = "", isError = false) {
    window.clearTimeout(statusTimeout);
    const warning = invalidSavedData ? invalidDataWarning : unsaved ? storageWarning : "";
    status.textContent = [message, warning].filter(Boolean).join(" ");
    status.dataset.kind = warning || isError ? "error" : "success";
    if (message && !warning && !isError) {
      statusTimeout = window.setTimeout(() => announce(), 4500);
    }
  }

  function save(message) {
    if (invalidSavedData) {
      unsaved = true;
      announce(message);
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      unsaved = false;
    } catch {
      unsaved = true;
    }
    if (message || unsaved || status.textContent.includes(storageWarning)) announce(message);
  }

  function readSavedData(value) {
    try {
      state = value === null ? emptyState() : parseBackup(value);
      invalidSavedData = false;
    } catch {
      invalidSavedData = true;
    }
  }

  function taskIsVisible(task) {
    if (filter === "open") return !task.done;
    if (filter === "done") return task.done;
    return true;
  }

  function removeButton(label, remove) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "remove-button";
    button.textContent = "×";
    button.setAttribute("aria-label", `Remove ${label}`);
    button.addEventListener("click", remove);
    return button;
  }

  function renderTasks() {
    const visibleTasks = state.tasks.filter(taskIsVisible);
    const done = state.tasks.filter((task) => task.done).length;
    taskCount.textContent = `${done} of ${state.tasks.length} complete`;
    taskProgress.value = state.tasks.length ? Math.round(done / state.tasks.length * 100) : 0;
    for (const button of filterButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.filter === filter));
    }
    taskEmpty.hidden = visibleTasks.length > 0;
    if (!state.tasks.length) taskEmpty.textContent = "Add a task to get started.";
    else if (filter === "open") taskEmpty.textContent = "No open tasks.";
    else if (filter === "done") taskEmpty.textContent = "No completed tasks yet.";

    taskList.replaceChildren(...visibleTasks.map((task, index) => {
      const row = document.createElement("li");
      row.className = "task-row";
      row.classList.toggle("is-done", task.done);

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.id = `task-${task.id}`;
      checkbox.checked = task.done;
      checkbox.addEventListener("change", () => {
        const hadFocus = document.activeElement === checkbox;
        task.done = checkbox.checked;
        save(task.done ? "Task completed." : "Task reopened.");
        renderTasks();
        if (hadFocus) (byId(checkbox.id) || taskList.querySelector("input") || taskInput).focus();
      });

      const label = document.createElement("label");
      label.htmlFor = checkbox.id;
      label.textContent = task.text;
      row.append(checkbox, label, removeButton(task.text, () => {
        state.tasks = state.tasks.filter((item) => item.id !== task.id);
        save("Task removed.");
        renderTasks();
        const next = Math.min(index, taskList.children.length - 1);
        (taskList.children[next]?.querySelector(".remove-button") || taskInput).focus();
      }));
      return row;
    }));
  }

  function renderLinks() {
    linkEmpty.hidden = state.links.length > 0;
    linkList.replaceChildren(...state.links.map((link, index) => {
      const row = document.createElement("li");
      row.className = "link-row";
      const anchor = document.createElement("a");
      anchor.href = link.url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = link.label;
      row.append(anchor, removeButton(link.label, () => {
        state.links = state.links.filter((item) => item.id !== link.id);
        save("Quick link removed.");
        renderLinks();
        const next = Math.min(index, linkList.children.length - 1);
        (linkList.children[next]?.querySelector(".remove-button") || linkLabel).focus();
      }));
      return row;
    }));
  }

  function renderDashboard() {
    refreshDate();
    focusInput.value = state.focusByDate[today] || "";
    noteInput.value = state.note;
    renderTasks();
    renderLinks();
  }

  function mergeBackup(incoming) {
    for (const [date, focus] of Object.entries(incoming.focusByDate)) {
      if (!state.focusByDate[date]?.trim()) state.focusByDate[date] = focus;
    }
    const taskIds = new Set(state.tasks.map((task) => task.id));
    for (const task of incoming.tasks) {
      if (!taskIds.has(task.id)) state.tasks.push(task);
    }
    const urls = new Set(state.links.map((link) => link.url));
    const linkIds = new Set(state.links.map((link) => link.id));
    for (const link of incoming.links) {
      if (urls.has(link.url)) continue;
      const id = linkIds.has(link.id) ? newId() : link.id;
      urls.add(link.url);
      linkIds.add(id);
      state.links.push({ ...link, id });
    }
    if (incoming.note.trim() && !`\n\n${state.note}\n\n`.includes(`\n\n${incoming.note}\n\n`)) {
      state.note = state.note.trim() ? `${state.note}\n\n${incoming.note}` : incoming.note;
    }
  }

  try {
    readSavedData(localStorage.getItem(storageKey));
  } catch {
    unsaved = true;
  }
  if (invalidSavedData || unsaved) announce();

  focusInput.addEventListener("input", () => {
    const text = focusInput.value;
    refreshDate();
    focusInput.value = text;
    if (text.trim()) state.focusByDate[today] = text;
    else delete state.focusByDate[today];
    save();
  });

  taskForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = taskInput.value.trim();
    if (!text) {
      announce("Enter a task first.", true);
      taskInput.focus();
      return;
    }
    state.tasks.push({ id: newId(), text, done: false });
    taskInput.value = "";
    if (filter === "done") filter = "open";
    save("Task added.");
    renderTasks();
    taskInput.focus();
  });

  for (const button of filterButtons) {
    button.addEventListener("click", () => {
      filter = button.dataset.filter;
      renderTasks();
    });
  }

  noteInput.addEventListener("input", () => {
    state.note = noteInput.value;
    save();
  });

  linkForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const label = linkLabel.value.trim();
    const url = normalizeUrl(linkUrl.value);
    if (!label) {
      announce("Enter a name for the quick link.", true);
      linkLabel.focus();
      return;
    }
    if (!url) {
      announce("Enter a website address such as example.com or https://example.com.", true);
      linkUrl.focus();
      return;
    }
    if (state.links.some((link) => link.url === url)) {
      announce("That quick link is already saved.", true);
      linkUrl.focus();
      return;
    }
    state.links.push({ id: newId(), label, url });
    linkForm.reset();
    save("Quick link added.");
    renderLinks();
    linkLabel.focus();
  });

  exportButton.addEventListener("click", () => {
    refreshDate();
    const backup = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(backup);
    const download = document.createElement("a");
    download.href = url;
    download.download = `daily-dashboard-${today}.json`;
    document.body.append(download);
    download.click();
    download.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce("Backup download started.");
  });

  importInput.addEventListener("change", async () => {
    const file = importInput.files[0];
    importInput.value = "";
    if (!file) return;
    try {
      const incoming = parseBackup(await file.text());
      mergeBackup(incoming);
      save("Backup imported. Existing entries were kept.");
      renderDashboard();
    } catch {
      announce("Import could not be completed. Choose a valid Daily Dashboard backup.", true);
    }
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    if (unsaved) return;
    const hadInvalidData = invalidSavedData;
    readSavedData(event.newValue);
    if (!invalidSavedData) renderDashboard();
    if (invalidSavedData || hadInvalidData) announce();
  });

  document.addEventListener("visibilitychange", refreshDate);
  window.setInterval(refreshDate, 60_000);
  renderDashboard();
})();

const recipeData = {
  "content-engine": {
    label: "Content Engine",
    description:
      "For channels that need a dependable weekly cadence with research, scripting, design, editing, and publishing in one repeatable loop.",
    tags: ["Weekly uploads", "Evergreen topics", "Solo creator"],
  },
  "faceless-channel": {
    label: "Faceless Channel",
    description:
      "For automation-heavy channels built around narration, stock footage prompts, packaging, and batch production.",
    tags: ["Voiceover", "Batch production", "System-first"],
  },
  "personal-brand": {
    label: "Personal Brand",
    description:
      "For founder-led and expert-led channels that want to systemize planning without losing personality.",
    tags: ["Authority building", "Face-forward", "Repurpose clips"],
  },
  "clip-factory": {
    label: "Clip Factory",
    description:
      "For teams turning long-form content into shorts, teasers, and repackaged daily outputs.",
    tags: ["Short-form", "Repurposing", "Daily distribution"],
  },
};

let currentPlan = null;
let currentChannel = { connected: false, uploadReady: false };
let publishPollTimeout = null;
const isFilePreview = window.location.protocol === "file:";

const runtimeBanner = document.getElementById("runtime-banner");
const runtimeTitle = document.getElementById("runtime-title");
const runtimeCopy = document.getElementById("runtime-copy");
const integrationGrid = document.getElementById("integration-grid");
const connectChannelLink = document.getElementById("connect-channel-link");
const refreshChannelButton = document.getElementById("refresh-channel");
const channelConnectionPill = document.getElementById("channel-connection-pill");
const channelName = document.getElementById("channel-name");
const channelSummary = document.getElementById("channel-summary");
const channelMetrics = document.getElementById("channel-metrics");
const publishForm = document.getElementById("publish-form");
const publishButton = document.getElementById("publish-button");
const publishFeedback = document.getElementById("publish-feedback");
const publishSource = document.getElementById("publish-source");
const publishPrivacy = document.getElementById("publish-privacy");
const publishAt = document.getElementById("publish-at");
const scheduleFeedback = document.getElementById("schedule-feedback");
const publishProgressLabel = document.getElementById("publish-progress-label");
const publishProgressValue = document.getElementById("publish-progress-value");
const publishProgressFill = document.getElementById("publish-progress-fill");
const publishResultTitle = document.getElementById("publish-result-title");
const publishResultSummary = document.getElementById("publish-result-summary");
const publishResultList = document.getElementById("publish-result-list");
const recipeGrid = document.getElementById("recipe-grid");
const workflowForm = document.getElementById("workflow-form");
const savePlanButton = document.getElementById("save-plan");
const refreshStatusButton = document.getElementById("refresh-status");
const generateButton = document.getElementById("generate-button");

const plannerFeedback = document.getElementById("planner-feedback");
const serverMode = document.getElementById("server-mode");
const serverModeCopy = document.getElementById("server-mode-copy");
const automationCount = document.getElementById("automation-count");
const generationMode = document.getElementById("generation-mode");
const openaiState = document.getElementById("openai-state");
const youtubeState = document.getElementById("youtube-state");

const planSource = document.getElementById("plan-source");
const planTitle = document.getElementById("plan-title");
const planSummary = document.getElementById("plan-summary");
const anglesList = document.getElementById("angles-list");
const pipelineList = document.getElementById("pipeline-list");
const assetsList = document.getElementById("assets-list");
const promptsList = document.getElementById("prompts-list");
const nextStepsList = document.getElementById("next-steps-list");
const scheduleTitle = document.getElementById("schedule-title");
const scheduleStrip = document.getElementById("schedule-strip");
const savedAutomations = document.getElementById("saved-automations");

const scrollButtons = document.querySelectorAll("[data-scroll-target]");

scrollButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const target = document.getElementById(button.dataset.scrollTarget);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

function setFeedback(message, isError = false) {
  plannerFeedback.textContent = message;
  plannerFeedback.classList.toggle("error", isError);
}

function setPublishFeedback(message, isError = false) {
  publishFeedback.textContent = message;
  publishFeedback.classList.toggle("error", isError);
}

function setScheduleFeedback(message, isError = false) {
  scheduleFeedback.textContent = message;
  scheduleFeedback.classList.toggle("error", isError);
}

function formatCount(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toLocaleString() : "--";
}

function showRuntimeBanner(title, copy) {
  runtimeTitle.textContent = title;
  runtimeCopy.textContent = copy;
  runtimeBanner.classList.remove("hidden");
}

function clearPublishPoll() {
  if (publishPollTimeout) {
    window.clearTimeout(publishPollTimeout);
    publishPollTimeout = null;
  }
}

function setPublishProgress(percent, label) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  publishProgressFill.style.width = `${safePercent}%`;
  publishProgressValue.textContent = `${safePercent}%`;
  publishProgressLabel.textContent = label;
}

function applyScheduleRules() {
  const scheduledValue = publishAt.value;

  if (!scheduledValue) {
    setScheduleFeedback(
      "Leave this empty for an immediate upload, or choose a future time to schedule publication."
    );
    return true;
  }

  const scheduledAt = new Date(scheduledValue);
  if (Number.isNaN(scheduledAt.getTime())) {
    setScheduleFeedback("Choose a valid future date and time.", true);
    return false;
  }

  if (scheduledAt.getTime() <= Date.now()) {
    setScheduleFeedback(
      "Choose a future date and time. This app blocks past schedule times so videos do not publish immediately by accident.",
      true
    );
    return false;
  }

  if (publishPrivacy.value !== "private") {
    publishPrivacy.value = "private";
  }

  setScheduleFeedback(
    "Scheduled YouTube publishes must stay private until the publish time. The app has locked this upload to private."
  );
  return true;
}

function setList(element, items, emptyText) {
  if (!items?.length) {
    element.classList.add("empty-state");
    element.innerHTML = `<li>${emptyText}</li>`;
    return;
  }

  element.classList.remove("empty-state");
  element.innerHTML = items.map((item) => `<li>${item}</li>`).join("");
}

function setPromptList(items) {
  if (!items?.length) {
    promptsList.classList.add("empty-state");
    promptsList.innerHTML = "<li>No prompt pack available yet.</li>";
    return;
  }

  promptsList.classList.remove("empty-state");
  promptsList.innerHTML = items
    .map((item) => `<li><strong>${item.label}:</strong> ${item.prompt}</li>`)
    .join("");
}

function renderPlan(plan) {
  currentPlan = plan;
  planSource.textContent =
    plan.source === "openai" ? "Live OpenAI" : "Backend fallback";
  planTitle.textContent = plan.title;
  planSummary.textContent = plan.summary;
  scheduleTitle.textContent = plan.scheduleTitle;

  setList(anglesList, plan.angles, "No angles generated yet.");
  setList(pipelineList, plan.pipeline, "No pipeline generated yet.");
  setList(assetsList, plan.assets, "No asset pack generated yet.");
  setPromptList(plan.prompts);
  setList(nextStepsList, plan.nextSteps, "No next steps generated yet.");

  scheduleStrip.innerHTML = (plan.schedule || [])
    .map((item) => `<span class="schedule-badge">${item}</span>`)
    .join("");

  savePlanButton.disabled = false;
}

function renderRecipes() {
  recipeGrid.innerHTML = "";

  Object.entries(recipeData).forEach(([key, recipe]) => {
    const card = document.createElement("article");
    card.className = "recipe-card";
    card.innerHTML = `
      <span class="pill subtle">${recipe.label}</span>
      <h3>${recipe.label}</h3>
      <p>${recipe.description}</p>
      <div class="tag-row">
        ${recipe.tags.map((tag) => `<span class="mini-tag">${tag}</span>`).join("")}
      </div>
      <button class="secondary" data-template-select="${key}" type="button">Use this mode</button>
    `;

    recipeGrid.appendChild(card);
  });

  recipeGrid.querySelectorAll("[data-template-select]").forEach((button) => {
    button.addEventListener("click", () => {
      document.getElementById("template").value = button.dataset.templateSelect;
      document.getElementById("planner").scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  });
}

function renderStatus(status) {
  integrationGrid.innerHTML = "";
  serverMode.textContent = status.modeLabel;
  serverModeCopy.textContent = status.modeSummary;
  generationMode.textContent = status.features.liveGeneration
    ? "OpenAI live"
    : "Offline fallback";

  const openaiService = status.services.find((service) => service.id === "openai");
  const youtubeService = status.services.find(
    (service) => service.id === "youtube-data-api"
  );
  const oauthService = status.services.find(
    (service) => service.id === "google-oauth"
  );

  openaiState.textContent = openaiService?.statusLabel ?? "Unknown";
  youtubeState.textContent =
    oauthService?.connected && youtubeService?.connected
      ? "Ready"
      : youtubeService?.statusLabel ?? "Needs setup";

  status.services.forEach((service) => {
    const card = document.createElement("article");
    card.className = "integration-card";
    card.innerHTML = `
      <div class="pill-row">
        <span class="status-pill ${service.status}">${service.statusLabel}</span>
        <span class="pill subtle">${service.purpose}</span>
      </div>
      <h3>${service.label}</h3>
      <p class="integration-meta">${service.summary}</p>
      <ul class="stack-list tight">
        ${service.steps.map((step) => `<li>${step}</li>`).join("")}
      </ul>
      <p class="integration-meta"><strong>Env:</strong> ${service.env.join(", ")}</p>
      <div class="link-row">
        ${service.links
          .map(
            (link) =>
              `<a href="${link.url}" target="_blank" rel="noreferrer">${link.label}</a>`
          )
          .join("")}
      </div>
    `;

    integrationGrid.appendChild(card);
  });

  connectChannelLink.href = status.authUrl || "#";
  connectChannelLink.classList.toggle("disabled-link", !status.authUrl);
}

function renderAutomations(items) {
  automationCount.textContent = String(items.length);

  if (!items.length) {
    savedAutomations.className = "saved-list empty-panel";
    savedAutomations.textContent = "No automations saved yet.";
    return;
  }

  savedAutomations.className = "saved-list";
  savedAutomations.innerHTML = items
    .map(
      (item) => `
        <article class="saved-card">
          <span class="pill subtle">${item.templateLabel}</span>
          <h3>${item.title}</h3>
          <p class="saved-meta">${item.summary}</p>
          <p class="saved-meta">Saved ${new Date(item.createdAt).toLocaleString()}</p>
        </article>
      `
    )
    .join("");
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

async function loadStatus() {
  const data = await fetchJson("/api/status");
  renderStatus(data);
}

function renderChannel(channel) {
  currentChannel = channel || { connected: false, uploadReady: false };

  if (!channel?.connected) {
    channelConnectionPill.className = "status-pill missing";
    channelConnectionPill.textContent = "Not connected";
    channelName.textContent = "No connected channel yet";
    channelSummary.textContent =
      channel?.summary ||
      "Connect a YouTube channel through Google OAuth to let the app read channel details and prepare for future upload automation.";
    channelMetrics.innerHTML = `
      <div><span>Subscribers</span><strong>--</strong></div>
      <div><span>Videos</span><strong>--</strong></div>
      <div><span>Views</span><strong>--</strong></div>
    `;
    connectChannelLink.textContent = "Connect YouTube channel";
    publishButton.disabled = true;
    publishSource.textContent = "Disconnected";
    setPublishProgress(0, "Idle");
    return;
  }

  if (!channel.uploadReady) {
    channelConnectionPill.className = "status-pill partial";
    channelConnectionPill.textContent = "Read only";
    channelName.textContent = channel.title;
    channelSummary.textContent =
      channel.summary ||
      "The channel is connected, but upload scope is missing. Reconnect to grant upload access.";
    channelMetrics.innerHTML = `
      <div><span>Subscribers</span><strong>${formatCount(
        channel.statistics?.subscriberCount
      )}</strong></div>
      <div><span>Videos</span><strong>${formatCount(
        channel.statistics?.videoCount
      )}</strong></div>
      <div><span>Views</span><strong>${formatCount(
        channel.statistics?.viewCount
      )}</strong></div>
    `;
    connectChannelLink.textContent = "Reconnect for upload access";
    publishButton.disabled = true;
    publishSource.textContent = "Needs upload scope";
    setPublishProgress(0, "Idle");
    return;
  }

  channelConnectionPill.className = "status-pill connected";
  channelConnectionPill.textContent = "Connected";
  channelName.textContent = channel.title;
  channelSummary.textContent = channel.summary;
  channelMetrics.innerHTML = `
    <div><span>Subscribers</span><strong>${formatCount(
      channel.statistics?.subscriberCount
    )}</strong></div>
    <div><span>Videos</span><strong>${formatCount(
      channel.statistics?.videoCount
    )}</strong></div>
    <div><span>Views</span><strong>${formatCount(
      channel.statistics?.viewCount
    )}</strong></div>
  `;
  connectChannelLink.textContent = "Reconnect YouTube channel";
  publishButton.disabled = false;
  publishSource.textContent = "Ready";
}

async function loadChannel() {
  const data = await fetchJson("/api/channel");
  renderChannel(data.channel);
}

async function loadAutomations() {
  const data = await fetchJson("/api/automations");
  renderAutomations(data.items);
}

workflowForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  generateButton.disabled = true;
  savePlanButton.disabled = true;
  setFeedback("Generating workflow on the backend...");

  const formData = new FormData(workflowForm);
  const payload = {
    niche: String(formData.get("niche") || "").trim(),
    audience: String(formData.get("audience") || "").trim(),
    idea: String(formData.get("idea") || "").trim(),
    template: String(formData.get("template") || "").trim(),
    goal: String(formData.get("goal") || "").trim(),
  };

  try {
    const data = await fetchJson("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    renderPlan(data.plan);
    setFeedback(data.plan.note || "Workflow generated successfully.");
  } catch (error) {
    setFeedback(error.message, true);
  } finally {
    generateButton.disabled = false;
  }
});

savePlanButton.addEventListener("click", async () => {
  if (!currentPlan) {
    return;
  }

  savePlanButton.disabled = true;
  setFeedback("Saving automation to the backend...");

  try {
    await fetchJson("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(currentPlan),
    });

    await loadAutomations();
    setFeedback("Automation saved.");
  } catch (error) {
    setFeedback(error.message, true);
    savePlanButton.disabled = false;
    return;
  }

  savePlanButton.disabled = false;
});

refreshStatusButton.addEventListener("click", async () => {
  refreshStatusButton.disabled = true;

  try {
    await Promise.all([loadStatus(), loadChannel()]);
  } catch (error) {
    setFeedback(error.message, true);
  } finally {
    refreshStatusButton.disabled = false;
  }
});

refreshChannelButton.addEventListener("click", async () => {
  refreshChannelButton.disabled = true;

  try {
    await loadChannel();
    setFeedback("Channel status refreshed.");
  } catch (error) {
    setFeedback(error.message, true);
  } finally {
    refreshChannelButton.disabled = false;
  }
});

function renderPublishResult(result) {
  publishSource.textContent = result.source || "YouTube";
  publishResultTitle.textContent = result.title;
  publishResultSummary.textContent = result.summary;
  publishResultList.classList.remove("empty-state");
  publishResultList.innerHTML = result.items.map((item) => `<li>${item}</li>`).join("");
}

function submitPublishForm(formData) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/publish");
    request.responseType = "json";

    request.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable) {
        setPublishProgress(10, "Sending file to app server");
        return;
      }

      const percent = event.total > 0 ? (event.loaded / event.total) * 45 : 0;
      setPublishProgress(percent, "Uploading file to app server");
    });

    request.addEventListener("load", () => {
      let data = request.response;

      if (!data) {
        try {
          data = JSON.parse(request.responseText || "{}");
        } catch {
          data = {};
        }
      }

      if (request.status >= 200 && request.status < 300) {
        resolve(data);
        return;
      }

      reject(new Error(data.error || "Upload request failed"));
    });

    request.addEventListener("error", () => {
      reject(new Error("Network error while starting the upload."));
    });

    request.send(formData);
  });
}

async function pollPublishJob(jobId) {
  try {
    const data = await fetchJson(`/api/publish/${jobId}`);
    const job = data.job;

    setPublishProgress(job.progressPercent, job.stageLabel);
    publishSource.textContent = job.sourceLabel;

    if (job.status === "completed") {
      renderPublishResult({
        source: "YouTube upload",
        title: job.result.title,
        summary: job.result.summary,
        items: [
          `Video ID: ${job.result.id}`,
          `Privacy: ${job.result.privacyStatus}`,
          ...(job.result.publishAt
            ? [`Scheduled: ${new Date(job.result.publishAt).toLocaleString()}`]
            : []),
          `Watch: ${job.result.url}`,
        ],
      });
      setPublishFeedback("Upload completed.");
      publishButton.disabled = !currentChannel.uploadReady;
      clearPublishPoll();
      return;
    }

    if (job.status === "failed") {
      setPublishFeedback(job.error || "Upload failed.", true);
      publishSource.textContent = "Failed";
      publishButton.disabled = !currentChannel.uploadReady;
      clearPublishPoll();
      return;
    }

    publishPollTimeout = window.setTimeout(() => {
      pollPublishJob(jobId);
    }, 1200);
  } catch (error) {
    setPublishFeedback(error.message, true);
    publishButton.disabled = !currentChannel.uploadReady;
    clearPublishPoll();
  }
}

publishForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentChannel.connected || !currentChannel.uploadReady) {
    setPublishFeedback(
      "Connect a YouTube channel with upload access before publishing.",
      true
    );
    return;
  }

  if (!applyScheduleRules()) {
    return;
  }

  clearPublishPoll();
  publishButton.disabled = true;
  setPublishFeedback("Starting upload...");
  setPublishProgress(3, "Preparing upload");

  const formData = new FormData(publishForm);

  try {
    const data = await submitPublishForm(formData);
    setPublishProgress(
      data.job.progressPercent,
      data.job.stageLabel || "Handing upload to YouTube"
    );
    publishSource.textContent = data.job.sourceLabel || "YouTube job";
    setPublishFeedback("The app is uploading your video to YouTube.");
    await pollPublishJob(data.job.id);
  } catch (error) {
    setPublishProgress(0, "Idle");
    setPublishFeedback(error.message, true);
    publishSource.textContent = "Error";
    publishButton.disabled = !currentChannel.uploadReady;
  }
});

publishAt.addEventListener("change", () => {
  applyScheduleRules();
});

publishPrivacy.addEventListener("change", () => {
  applyScheduleRules();
});

async function init() {
  renderRecipes();
  applyScheduleRules();

  if (isFilePreview) {
    showRuntimeBanner(
      "Opened from a local file",
      "This page is running in file preview mode, so backend routes are unavailable. Start the Node server with npm start, then open http://localhost:3000 for live generation and saved automations."
    );
    serverMode.textContent = "File preview";
    serverModeCopy.textContent =
      "Design is visible, but server-powered features are disabled until the app runs through localhost.";
    generationMode.textContent = "Unavailable";
    openaiState.textContent = "Server required";
    youtubeState.textContent = "Server required";
    generateButton.disabled = true;
    savePlanButton.disabled = true;
    refreshStatusButton.disabled = true;
    refreshChannelButton.disabled = true;
    connectChannelLink.classList.add("disabled-link");
    publishButton.disabled = true;
    publishPrivacy.disabled = true;
    publishAt.disabled = true;
    integrationGrid.innerHTML = `
      <article class="integration-card">
        <span class="status-pill missing">Server required</span>
        <h3>Run the app through localhost</h3>
        <p class="integration-meta">This upgraded version needs the backend server. Use <code>npm start</code>, then open <code>http://localhost:3000</code>.</p>
        <ul class="stack-list tight">
          <li>Copy <code>.env.example</code> to <code>.env</code></li>
          <li>Add <code>OPENAI_API_KEY</code> when you want live generation</li>
          <li>Open the app from the server, not from <code>file://</code></li>
        </ul>
      </article>
    `;
    renderChannel({
      connected: false,
      summary:
        "OAuth and channel status are only available when the backend server is running through localhost.",
    });
    publishSource.textContent = "Server required";
    setPublishProgress(0, "Server required");
    renderAutomations([]);
    setPublishFeedback("Uploads are disabled in file preview mode.", true);
    setFeedback("Server features are disabled in file preview mode.", true);
    return;
  }

  try {
    await Promise.all([loadStatus(), loadChannel(), loadAutomations()]);
  } catch (error) {
    showRuntimeBanner(
      "Backend not reachable",
      "Start the Node server with npm start, then reload http://localhost:3000. The interface can render without the backend, but generation and persistence will stay offline until the server is running."
    );
    integrationGrid.innerHTML = `
      <article class="integration-card">
        <span class="status-pill missing">Backend unavailable</span>
        <h3>Server connection failed</h3>
        <p class="integration-meta">${error.message}</p>
      </article>
    `;
    renderChannel({
      connected: false,
      summary:
        "Start the backend to check Google OAuth state and connected YouTube channel details.",
    });
    publishButton.disabled = true;
    setPublishProgress(0, "Backend offline");
    setFeedback("Start the backend server to use the live app.", true);
  }
}

init();

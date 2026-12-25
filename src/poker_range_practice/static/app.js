// Global state
let stats = {
    correct: 0,
    total: 0
};

let evalMode = false;
let preflopGuideMode = false;

let currentConfig = {
    position: null,
    action: null,
    stackDepth: null,
    availableActions: []
};

// Eval multi-select state
let evalSelectedPositions = new Set();
let evalSelectedDepths = new Set();
let evalAllDepths = [];  // union of depths for selected positions
let evalHandCount = 20;
let evalHandsDone = 0;
let evalResults = {};  // key -> { correct, total, label, position, action, stackDepth }

let currentHand = null;
let currentScenario = { action: null, label: null, position: null, stackDepth: null };

// Table view of the current hand
let currentSpot = { kind: 'open', villain: null };  // preflop action in front of hero
let currentHeroCards = [];
let currentAnswer = null;                           // hero's answer, once given

// DOM elements
const configScreen        = document.getElementById('config-screen');
const practiceScreen      = document.getElementById('practice-screen');
const positionSelect      = document.getElementById('position');
const actionSelect        = document.getElementById('action');
const stackDepthSelect    = document.getElementById('stack-depth');
const actionFormGroup     = document.getElementById('action-form-group');
const startBtn            = document.getElementById('start-btn');
const configDisplay       = document.getElementById('config-display');
const evalContext    = document.getElementById('eval-context');
const evalCtxPos     = document.getElementById('eval-ctx-pos');
const evalCtxStack   = document.getElementById('eval-ctx-stack');
const evalCtxDesc    = document.getElementById('eval-ctx-desc');
const preflopQuestion     = document.getElementById('preflop-question');
const buttonGroup         = document.querySelector('.button-group');
const backBtn             = document.getElementById('back-btn');
const nextBtn             = document.getElementById('next-btn');
const feedbackDiv         = document.getElementById('feedback');

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    loadPositions();
    setupEventListeners();
});

function setupEventListeners() {
    document.getElementById('mode-classic').addEventListener('click', () => setMode('classic'));
    document.getElementById('mode-eval').addEventListener('click',   () => setMode('eval'));
    document.getElementById('mode-guide').addEventListener('click',  () => setMode('guide'));
    document.getElementById('preflop-guide-back-btn').addEventListener('click', () => {
        document.getElementById('preflop-guide-screen').classList.remove('active');
        configScreen.classList.add('active');
    });
    positionSelect.addEventListener('change', onPositionChange);
    actionSelect.addEventListener('change', onActionChange);
    stackDepthSelect.addEventListener('change', onStackDepthChange);
    startBtn.addEventListener('click', startPractice);
    nextBtn.onclick = loadNextHand;
    backBtn.addEventListener('click', backToMenu);
    document.getElementById('results-back-btn').addEventListener('click', backToMenu);
    document.getElementById('results-retry-btn').addEventListener('click', retryEval);

    document.getElementById('eval-count-input').addEventListener('input', e => {
        const v = parseInt(e.target.value, 10);
        if (v > 0) evalHandCount = v;
    });
}

function setMode(mode) {
    evalMode = mode === 'eval';
    preflopGuideMode = mode === 'guide';

    document.getElementById('mode-classic').classList.toggle('active', mode === 'classic');
    document.getElementById('mode-eval').classList.toggle('active', mode === 'eval');
    document.getElementById('mode-guide').classList.toggle('active', mode === 'guide');

    // Only classic shows config controls; guide auto-opens its own screen
    document.getElementById('classic-position-group').style.display = mode === 'classic' ? '' : 'none';
    document.getElementById('classic-depth-group').style.display    = mode === 'classic' ? '' : 'none';
    actionFormGroup.style.display = mode === 'classic' ? '' : 'none';

    // Eval-only controls
    document.getElementById('eval-position-group').style.display = evalMode ? '' : 'none';
    document.getElementById('eval-depth-group').style.display    = evalMode ? '' : 'none';
    document.getElementById('eval-count-group').style.display    = evalMode ? '' : 'none';

    // Start button: hidden in guide mode (guide opens immediately)
    startBtn.style.display = preflopGuideMode ? 'none' : '';
    startBtn.textContent   = 'Start Practice';

    // Reset classic selects
    positionSelect.value = '';
    actionSelect.innerHTML = '<option value="">Choose action...</option>';
    actionSelect.disabled = true;
    stackDepthSelect.innerHTML = '<option value="">Choose stack depth...</option>';
    stackDepthSelect.disabled = true;
    startBtn.disabled = true;

    // Reset eval multi-select
    evalSelectedPositions.clear();
    evalSelectedDepths.clear();
    evalAllDepths = [];
    evalHandsDone = 0;
    evalResults = {};
    document.getElementById('eval-depths-buttons').innerHTML = '';

    if (evalMode) loadEvalPositions();
    if (preflopGuideMode) autoOpenPreflopGuide();
}

async function loadPositions() {
    try {
        const positions = await fetch('/api/positions').then(r => r.json());
        positions.forEach(pos => {
            const opt = document.createElement('option');
            opt.value = pos;
            opt.textContent = pos;
            positionSelect.appendChild(opt);
        });
    } catch (e) {
        console.error('Error loading positions:', e);
    }
}

async function loadEvalPositions() {
    try {
        const positions = await fetch('/api/positions').then(r => r.json());
        const container = document.getElementById('eval-positions-buttons');
        container.innerHTML = '';
        positions.forEach(pos => {
            const btn = document.createElement('button');
            btn.className = 'eval-toggle-btn';
            btn.textContent = pos;
            btn.dataset.value = pos;
            btn.addEventListener('click', () => toggleEvalPosition(pos, btn));
            container.appendChild(btn);
        });
    } catch (e) {
        console.error('Error loading eval positions:', e);
    }
}

async function toggleEvalPosition(pos, btn) {
    if (evalSelectedPositions.has(pos)) {
        evalSelectedPositions.delete(pos);
        btn.classList.remove('selected');
    } else {
        evalSelectedPositions.add(pos);
        btn.classList.add('selected');
    }
    await refreshEvalDepths();
    updateEvalStartBtn();
}

async function refreshEvalDepths() {
    // Collect union of stack depths for all selected positions
    const depthSet = new Set();
    for (const pos of evalSelectedPositions) {
        try {
            const depths = await fetch(`/api/eval/stack-depths/${pos}`).then(r => r.json());
            depths.forEach(d => depthSet.add(d));
        } catch (e) {
            console.error('Error loading eval stack depths:', e);
        }
    }
    evalAllDepths = [...depthSet].sort((a, b) => parseInt(b, 10) - parseInt(a, 10));

    // Remove depths no longer available
    for (const d of evalSelectedDepths) {
        if (!depthSet.has(d)) evalSelectedDepths.delete(d);
    }

    const container = document.getElementById('eval-depths-buttons');
    container.innerHTML = '';
    evalAllDepths.forEach(depth => {
        const btn = document.createElement('button');
        btn.className = 'eval-toggle-btn';
        btn.textContent = depth;
        btn.dataset.value = depth;
        if (evalSelectedDepths.has(depth)) btn.classList.add('selected');
        btn.addEventListener('click', () => toggleEvalDepth(depth, btn));
        container.appendChild(btn);
    });

    document.getElementById('eval-depth-group').style.display =
        evalSelectedPositions.size > 0 ? '' : 'none';
}

function toggleEvalDepth(depth, btn) {
    if (evalSelectedDepths.has(depth)) {
        evalSelectedDepths.delete(depth);
        btn.classList.remove('selected');
    } else {
        evalSelectedDepths.add(depth);
        btn.classList.add('selected');
    }
    updateEvalStartBtn();
}

function updateEvalStartBtn() {
    startBtn.disabled = evalSelectedPositions.size === 0 || evalSelectedDepths.size === 0;
}

async function onPositionChange() {
    const position = positionSelect.value;
    actionSelect.innerHTML = '<option value="">Choose action...</option>';
    stackDepthSelect.innerHTML = '<option value="">Choose stack depth...</option>';
    actionSelect.disabled = true;
    stackDepthSelect.disabled = true;
    startBtn.disabled = true;

    if (!position) return;

    try {
        const actions = await fetch(`/api/actions/${position}`).then(r => r.json());
        actions.forEach(({ value, label }) => {
            const opt = document.createElement('option');
            opt.value = value;
            opt.textContent = label;
            actionSelect.appendChild(opt);
        });
        actionSelect.disabled = false;
    } catch (e) {
        console.error('Error loading actions:', e);
    }
}

async function onActionChange() {
    const position = positionSelect.value;
    const action   = actionSelect.value;
    stackDepthSelect.innerHTML = '<option value="">Choose stack depth...</option>';
    stackDepthSelect.disabled = !action;
    startBtn.disabled = true;
    if (!action) return;
    try {
        const depths = await fetch(`/api/stack-depths/${position}/${action}`).then(r => r.json());
        depths.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d;
            opt.textContent = d;
            stackDepthSelect.appendChild(opt);
        });
    } catch (e) {
        console.error('Error loading stack depths:', e);
    }
}

function onStackDepthChange() {
    startBtn.disabled = !stackDepthSelect.value;
}

async function startPractice() {
    if (preflopGuideMode) { showPreflopGuide(); return; }
    currentConfig.position   = evalMode ? null : positionSelect.value;
    currentConfig.action     = evalMode ? null : actionSelect.value;
    currentConfig.stackDepth = evalMode ? null : stackDepthSelect.value;

    try {
        let data;
        if (evalMode) {
            const positions   = [...evalSelectedPositions];
            const stack_depths = [...evalSelectedDepths];
            const res = await fetch('/api/eval/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ positions, stack_depths }),
            });
            data = await res.json();
            const posLabel   = positions.join(', ');
            const depthLabel = stack_depths.join(', ');
            configDisplay.textContent =
                `${posLabel} — Évaluation — ${depthLabel}`;
            evalHandsDone = 0;
            evalResults = {};
        } else {
            const res = await fetch('/api/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    position:    currentConfig.position,
                    action:      currentConfig.action,
                    stack_depth: currentConfig.stackDepth,
                }),
            });
            data = await res.json();
            const actionLabel = actionSelect.options[actionSelect.selectedIndex].textContent;
            configDisplay.textContent =
                `${currentConfig.position} - ${actionLabel} - ${currentConfig.stackDepth} (${data.range_size} hands)`;
            currentConfig.availableActions = data.available_actions || ['in_range'];
            currentSpot = data.spot;
            setupActionButtons();
        }

        if (data.success) {
            configScreen.classList.remove('active');
            practiceScreen.classList.add('active');
            practiceScreen.scrollIntoView({ behavior: 'smooth', block: 'start' });
            if (evalMode) {
                document.getElementById('eval-progress').classList.remove('hidden');
                updateEvalProgress();
            } else {
                document.getElementById('eval-progress').classList.add('hidden');
            }
            loadNextHand();
        }
    } catch (e) {
        console.error('Error starting practice:', e);
    }
}

const ACTION_COLORS = {
    'in_range':    '#28a745',
    'open':        '#28a745',
    '3bet':        '#d9534f',
    '3bet_light':  '#e8901a',
    '4bet':        '#8e44ad',
    'call':        '#2980b9',
    'limp':        '#f0ad4e',
    'check':       '#f0ad4e',
    'raise':       '#d9534f',
    'raise_allin': '#8e44ad',
    'fold':        '#aaa',
    'default':     '#6c757d',
};

function getActionColor(action) {
    return ACTION_COLORS[action] || ACTION_COLORS[action.split('_')[0]] || ACTION_COLORS['default'];
}

const ACTION_LABELS = {
    'in_range':    '✓ In Range',
    'fold':        '✗ Fold',
    'limp':        'Limp',
    'raise_allin': 'All-in',
};

function getActionLabel(action) {
    return ACTION_LABELS[action] || action.charAt(0).toUpperCase() + action.slice(1).replace('_', ' ');
}

function getActionName(action) {
    return getActionLabel(action).replace(/^[✓✗] /, '');
}

function setupActionButtons() {
    buttonGroup.innerHTML = '';
    const actions = [...currentConfig.availableActions];
    actions.forEach(action => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-large action-btn';
        btn.textContent = getActionLabel(action);
        btn.style.backgroundColor = getActionColor(action);
        btn.style.color = 'white';
        btn.dataset.action = action;
        btn.addEventListener('click', () => submitAnswer(action));
        buttonGroup.appendChild(btn);
    });

    // Always add Fold last
    const foldBtn = document.createElement('button');
    foldBtn.className = 'btn btn-large action-btn';
    foldBtn.textContent = '✗ Fold';
    foldBtn.style.backgroundColor = ACTION_COLORS['fold'];
    foldBtn.style.color = 'white';
    foldBtn.dataset.action = 'fold';
    foldBtn.addEventListener('click', () => submitAnswer('fold'));
    buttonGroup.appendChild(foldBtn);
}

async function loadNextHand() {
    feedbackDiv.classList.add('hidden');
    nextBtn.style.display = 'none';

    const btns = document.querySelectorAll('.action-btn');
    btns.forEach(btn => {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.transform = 'none';
        btn.style.boxShadow = 'none';
        btn.style.border = 'none';
        btn.textContent = getActionLabel(btn.dataset.action);
        if (btn.dataset.action === 'fold') btn.textContent = '✗ Fold';
    });

    try {
        if (evalMode) {
            const data = await fetch('/api/eval/next-hand').then(r => r.json());
            currentHand     = data.hand;
            currentScenario = {
                action:     data.scenario_action,
                label:      data.scenario_label,
                position:   data.position,
                stackDepth: data.stack_depth,
            };
            currentConfig.availableActions = data.available_actions;
            currentSpot = data.spot;

            evalCtxPos.textContent   = data.position;
            evalCtxStack.textContent = data.stack_depth;
            evalCtxDesc.textContent  = data.scenario_label;
            evalContext.classList.remove('hidden');
            preflopQuestion.style.display = 'none';
            setupActionButtons();
        } else {
            const data = await fetch('/api/next-hand').then(r => r.json());
            currentHand = data.hand;
            evalContext.classList.add('hidden');
            preflopQuestion.style.display = '';
        }
        currentHeroCards = tableCardsForHand(currentHand);
        currentAnswer = null;
        renderPreflopTable({ animate: true });
    } catch (e) {
        console.error('Error loading next hand:', e);
    }
}

function renderPreflopTable({ animate = false } = {}) {
    const position = evalMode ? currentScenario.position : currentConfig.position;
    const stack    = parseInt(evalMode ? currentScenario.stackDepth : currentConfig.stackDepth, 10);
    // When calling is hero's only way to continue, villain has shoved.
    const actions      = currentConfig.availableActions;
    const villainAllIn = actions.length === 1 && actions[0] === 'call';

    renderPokerTable({
        street:       'preflop',
        hero:         position,
        villain:      currentSpot.villain,
        stack,
        preflop:      buildPreflopSpot(position, currentSpot, stack, villainAllIn),
        heroCards:    currentHeroCards,
        heroLabel:    currentHand,
        villainCards: null,
        board:        [],
        flop:         [],
        heroAnswer:   currentAnswer,
        toAct:        currentAnswer ? null : position,
    }, { animate, tableId: 'preflop-table', historyId: 'preflop-history' });
}

async function submitAnswer(action) {
    document.querySelectorAll('.action-btn').forEach(btn => btn.disabled = true);

    try {
        let data;
        if (evalMode) {
            const res = await fetch('/api/eval/check-answer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    hand:            currentHand,
                    scenario_action: currentScenario.action,
                    user_action:     action,
                    position:        currentScenario.position,
                    stack_depth:     currentScenario.stackDepth,
                }),
            });
            data = await res.json();
        } else {
            const res = await fetch('/api/check-answer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ hand: currentHand, action }),
            });
            data = await res.json();
        }

        stats.total++;
        if (data.correct) stats.correct++;
        updateStats();
        showFeedback(data);

        currentAnswer = {
            pos:   evalMode ? currentScenario.position : currentConfig.position,
            type:  action === 'fold' ? 'fold' : 'answer',
            label: getActionName(action),
        };
        renderPreflopTable();

        if (evalMode) {
            // Track per-range results
            const key = `${currentScenario.position}/${currentScenario.action}@${currentScenario.stackDepth}`;
            if (!evalResults[key]) {
                evalResults[key] = {
                    correct: 0, total: 0,
                    label:      currentScenario.label,
                    position:   currentScenario.position,
                    action:     currentScenario.action,
                    stackDepth: currentScenario.stackDepth,
                };
            }
            evalResults[key].total++;
            if (data.correct) evalResults[key].correct++;

            evalHandsDone++;
            updateEvalProgress();

            if (evalHandsDone >= evalHandCount) {
                nextBtn.textContent = 'Voir les résultats →';
                nextBtn.onclick = showEvalResults;
            } else {
                nextBtn.textContent = 'Main suivante →';
                nextBtn.onclick = loadNextHand;
            }
        }

        nextBtn.style.display = 'block';
    } catch (e) {
        console.error('Error checking answer:', e);
    }
}

function showFeedback(data) {
    feedbackDiv.classList.remove('hidden', 'correct', 'incorrect');

    const actualAction = data.actual_action;
    const correctBtn = document.querySelector(`.action-btn[data-action="${actualAction}"]`);
    if (correctBtn) {
        correctBtn.style.opacity = '1';
        correctBtn.style.transform = 'scale(1.05)';
        correctBtn.style.boxShadow = '0 0 15px rgba(255, 215, 0, 0.7)';
        correctBtn.style.border = '3px solid white';
        if (!correctBtn.textContent.includes('✓') && !correctBtn.textContent.includes('✗')) {
            correctBtn.textContent = '✓ ' + correctBtn.textContent;
        }
    }

    document.querySelectorAll('.action-btn').forEach(btn => {
        if (btn !== correctBtn) btn.style.opacity = '0.5';
    });

    if (data.correct) {
        feedbackDiv.classList.add('correct');
        let html = '<div class="feedback-title">✓ CORRECT!</div>';
        if (data.user_action === 'fold') {
            html += `<div class="feedback-detail">Correct fold.</div>`;
        } else {
            html += `<div class="feedback-detail">Yes, it is ${getActionName(data.user_action)}.</div>`;
        }
        if (data.bottom_of_range) {
            html += `<div class="feedback-detail">Bottom of ${getActionName(data.actual_action)} range: <strong>${data.bottom_of_range}</strong></div>`;
        }
        feedbackDiv.innerHTML = html;
    } else {
        feedbackDiv.classList.add('incorrect');
        let html = '<div class="feedback-title">✗ INCORRECT</div>';
        html += `<div class="feedback-detail">You picked: <strong>${getActionName(data.user_action)}</strong> — Actual: <strong>${getActionName(data.actual_action)}</strong></div>`;
        if (data.bottom_of_range) {
            html += `<div class="feedback-detail">Bottom of ${getActionName(data.actual_action)} range: <strong>${data.bottom_of_range}</strong></div>`;
        }
        if (data.closest_hand) {
            html += `<div class="feedback-detail">Closest hand in range: <strong>${data.closest_hand}</strong></div>`;
        }
        feedbackDiv.innerHTML = html;
    }
}

function updateStats() {
    document.getElementById('correct').textContent  = stats.correct;
    document.getElementById('total').textContent    = stats.total;
    const accuracy = stats.total > 0 ? ((stats.correct / stats.total) * 100).toFixed(1) : 0;
    document.getElementById('accuracy').textContent = accuracy + '%';
}

function updateEvalProgress() {
    const pct = Math.round((evalHandsDone / evalHandCount) * 100);
    document.getElementById('eval-progress-bar').style.width = `${pct}%`;
    document.getElementById('eval-progress-label').textContent = `${evalHandsDone} / ${evalHandCount}`;
}

function showEvalResults() {
    practiceScreen.classList.remove('active');
    document.getElementById('results-screen').classList.add('active');
    renderResults();
}

function renderResults() {
    const overall = document.getElementById('results-overall');
    const tableWrap = document.getElementById('results-table');

    const totalCorrect = Object.values(evalResults).reduce((s, r) => s + r.correct, 0);
    const totalTotal   = Object.values(evalResults).reduce((s, r) => s + r.total, 0);
    const globalPct    = totalTotal > 0 ? Math.round((totalCorrect / totalTotal) * 100) : 0;

    const globalColor = globalPct >= 75 ? '#28a745' : globalPct >= 50 ? '#f0ad4e' : '#dc3545';
    overall.innerHTML = `
        <div class="results-score" style="color:${globalColor}">
            ${totalCorrect} / ${totalTotal}
            <span class="results-pct">${globalPct}%</span>
        </div>
    `;

    // Sort ranges: worst accuracy first
    const rows = Object.values(evalResults).sort((a, b) => {
        const pa = a.correct / a.total;
        const pb = b.correct / b.total;
        return pa - pb;
    });

    let html = '';
    rows.forEach(r => {
        const pct    = Math.round((r.correct / r.total) * 100);
        const bg     = pct >= 75 ? '#d4edda' : pct >= 50 ? '#fff3cd' : '#f8d7da';
        const color  = pct >= 75 ? '#155724' : pct >= 50 ? '#856404' : '#721c24';
        html += `
            <div class="result-card-item">
                <div class="result-card-top">
                    <div class="result-card-identity">
                        <span class="result-pos-badge">${r.position}</span>
                        <span class="result-stack-pill">${r.stackDepth}</span>
                    </div>
                    <div class="result-score-badge" style="background:${bg};color:${color}">
                        <span class="result-score-pct">${pct}%</span>
                        <span class="result-score-frac">${r.correct}/${r.total}</span>
                    </div>
                </div>
                <div class="result-card-label">${r.label}</div>
            </div>
        `;
    });
    tableWrap.innerHTML = html;
}

function retryEval() {
    document.getElementById('results-screen').classList.remove('active');
    evalHandsDone = 0;
    evalResults = {};
    startPractice();
}

function backToMenu() {
    practiceScreen.classList.remove('active');
    document.getElementById('results-screen').classList.remove('active');
    document.getElementById('preflop-guide-screen').classList.remove('active');
    configScreen.classList.add('active');
    feedbackDiv.classList.add('hidden');
    nextBtn.style.display = 'none';
    nextBtn.textContent = 'Next Hand →';
    nextBtn.onclick = loadNextHand;
}

// ─── Preflop Guide / Range Matrix ────────────

const MATRIX_RANKS = ['A','K','Q','J','T','9','8','7','6','5','4','3','2'];

const preflopGuideState = { position: null, action: null, stackDepth: null };

async function autoOpenPreflopGuide() {
    try {
        const positions = await fetch('/api/positions').then(r => r.json());
        if (!positions.length) return;
        if (!positions.includes(preflopGuideState.position)) {
            preflopGuideState.position   = positions[0];
            preflopGuideState.action     = null;
            preflopGuideState.stackDepth = null;
        }
        await renderPreflopGuideNav();
        await updatePreflopGuideContent();
        configScreen.classList.remove('active');
        document.getElementById('preflop-guide-screen').classList.add('active');
    } catch (e) {
        console.error('Error opening preflop guide:', e);
    }
}

async function showPreflopGuide() {
    preflopGuideState.position   = positionSelect.value;
    preflopGuideState.action     = actionSelect.value;
    preflopGuideState.stackDepth = stackDepthSelect.value;

    await renderPreflopGuideNav();
    await updatePreflopGuideContent();

    configScreen.classList.remove('active');
    document.getElementById('preflop-guide-screen').classList.add('active');
}

async function renderPreflopGuideNav() {
    const positions = await fetch('/api/positions').then(r => r.json());
    const posCont   = document.getElementById('preflop-nav-positions');
    posCont.innerHTML = '';
    positions.forEach(pos => {
        const btn = document.createElement('button');
        btn.className = 'guide-nav-btn' + (pos === preflopGuideState.position ? ' active' : '');
        btn.textContent = pos;
        btn.addEventListener('click', async () => {
            preflopGuideState.position = pos;
            posCont.querySelectorAll('.guide-nav-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            await updatePreflopGuideActions();
        });
        posCont.appendChild(btn);
    });
    await updatePreflopGuideActions();
}

async function updatePreflopGuideActions() {
    const actions  = await fetch(`/api/actions/${preflopGuideState.position}`).then(r => r.json());
    const actCont  = document.getElementById('preflop-nav-actions');
    actCont.innerHTML = '';

    const actionValues = actions.map(a => a.value);
    if (!actionValues.includes(preflopGuideState.action)) {
        preflopGuideState.action = actionValues[0] || null;
    }

    actions.forEach(({ value, label }) => {
        const btn = document.createElement('button');
        btn.className = 'guide-nav-btn' + (value === preflopGuideState.action ? ' active' : '');
        btn.textContent = label;
        btn.addEventListener('click', async () => {
            preflopGuideState.action = value;
            actCont.querySelectorAll('.guide-nav-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            await updatePreflopGuideDepths();
        });
        actCont.appendChild(btn);
    });
    await updatePreflopGuideDepths();
}

async function updatePreflopGuideDepths() {
    if (!preflopGuideState.action) return;
    const depths   = await fetch(`/api/stack-depths/${preflopGuideState.position}/${preflopGuideState.action}`).then(r => r.json());
    const depthCont = document.getElementById('preflop-nav-depths');
    depthCont.innerHTML = '';

    if (!depths.includes(preflopGuideState.stackDepth)) {
        preflopGuideState.stackDepth = depths[0] || null;
    }

    depths.forEach(d => {
        const btn = document.createElement('button');
        btn.className = 'guide-nav-btn' + (d === preflopGuideState.stackDepth ? ' active' : '');
        btn.textContent = d;
        btn.addEventListener('click', async () => {
            preflopGuideState.stackDepth = d;
            depthCont.querySelectorAll('.guide-nav-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            await updatePreflopGuideContent();
        });
        depthCont.appendChild(btn);
    });
    await updatePreflopGuideContent();
}

async function updatePreflopGuideContent() {
    const { position, action, stackDepth } = preflopGuideState;
    if (!position || !action || !stackDepth) return;
    try {
        const url = `/api/range-matrix?position=${encodeURIComponent(position)}&action=${encodeURIComponent(action)}&stack_depth=${encodeURIComponent(stackDepth)}`;
        const data = await fetch(url).then(r => r.json());

        const actionLabel = document.querySelector('#preflop-nav-actions .guide-nav-btn.active')?.textContent || action;
        document.getElementById('preflop-guide-title').textContent =
            `${position} — ${actionLabel} — ${stackDepth}`;
        document.getElementById('preflop-guide-content').innerHTML =
            renderRangeMatrix(data.range, data.available_actions);
    } catch (e) {
        console.error('Error loading range matrix:', e);
    }
}

function renderRangeMatrix(range, availableActions) {
    // Legend
    const activeActions = availableActions.filter(a => a !== 'fold');
    let html = '<div class="matrix-legend">';
    activeActions.forEach(a => {
        html += `<span class="matrix-legend-item" style="background:${getActionColor(a)}">${getActionLabel(a)}</span>`;
    });
    html += `<span class="matrix-legend-item matrix-legend-fold">Fold / hors range</span>`;
    html += '</div>';

    // Stats: how many hands per action
    const counts = {};
    Object.values(range).forEach(a => { counts[a] = (counts[a] || 0) + 1; });
    const inCount = Object.entries(counts)
        .filter(([a]) => a !== 'fold')
        .reduce((s, [, n]) => s + n, 0);
    html += `<p class="matrix-stats">${inCount} combos en range</p>`;

    // 13×13 table
    html += '<div class="matrix-wrap"><table class="range-matrix"><tbody>';

    MATRIX_RANKS.forEach((rowR, i) => {
        html += `<tr>`;
        MATRIX_RANKS.forEach((colR, j) => {
            let hand;
            if (i === j)      hand = `${rowR}${rowR}`;
            else if (i < j)   hand = `${rowR}${colR}s`;
            else               hand = `${colR}${rowR}o`;

            const action = range[hand] || 'fold';
            const isFold = action === 'fold';
            const bg     = isFold ? '' : `background:${getActionColor(action)};`;
            const cls    = isFold ? 'matrix-cell matrix-cell--fold' : 'matrix-cell matrix-cell--in';

            // Suited upper-right diagonal gets italic style hint
            const suitedCls = (i < j) ? ' matrix-cell--s' : (i > j) ? ' matrix-cell--o' : ' matrix-cell--p';
            html += `<td class="${cls}${suitedCls}" style="${bg}" title="${hand}: ${action}">${hand}</td>`;
        });
        html += '</tr>';
    });

    html += '</tbody></table></div>';
    return html;
}

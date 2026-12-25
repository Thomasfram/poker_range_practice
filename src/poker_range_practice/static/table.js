// ─────────────────────────────────────────────
//  POKER TABLE — 6-max table view for the flop quiz
// ─────────────────────────────────────────────

// Clockwise around the table, starting with the first seat to act preflop.
const TABLE_SEATS = ['LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const POSTFLOP_ORDER = ['SB', 'BB', 'LJ', 'HJ', 'CO', 'BTN'];

// Anchors in % of the table box. Slot 0 is hero (bottom), then clockwise.
const TABLE_SLOTS = [
    { seat: [50, 83], bet: [50, 61.5], dealer: [31, 72] },
    { seat: [10, 62], bet: [27, 56],   dealer: [22, 70] },
    { seat: [15, 24], bet: [29, 36],   dealer: [27, 24] },
    { seat: [50, 13], bet: [50, 30.5], dealer: [37, 21] },
    { seat: [85, 24], bet: [71, 36],   dealer: [73, 24] },
    { seat: [90, 62], bet: [73, 56],   dealer: [78, 70] },
];

// Narrow screens: the board takes most of the width, so bets sit above or beside the seats instead.
const TABLE_SLOTS_COMPACT = [
    { seat: [50, 83], bet: [50, 62.5], dealer: [30, 73] },
    { seat: [12, 62], bet: [16, 45],   dealer: [27, 62] },
    { seat: [15, 25], bet: [44, 23.5], dealer: [15, 41] },
    { seat: [50, 13], bet: [50, 29],   dealer: [37, 21] },
    { seat: [85, 25], bet: [56, 23.5], dealer: [85, 41] },
    { seat: [88, 62], bet: [84, 45],   dealer: [73, 62] },
];

// Same breakpoint as the .pt mobile rules in style.css.
const TABLE_COMPACT_QUERY = window.matchMedia('(max-width: 600px)');

// Display-only sizes: the quiz itself reasons in % of pot.
const OPEN_SIZE_BB    = { 20: 2,   50: 2.3, 100: 2.5 };
const SB_OPEN_SIZE_BB = { 20: 2.5, 50: 3,   100: 3 };

const TABLE_RED_SUITS = new Set(['♥', '♦']);

const TABLE_ACTION_LABELS = {
    raise: 'Raise', limp: 'Limp', call: 'Call', check: 'Check', fold: 'Fold', bet: 'Bet',
};

function roundBB(x) {
    return Math.round(x * 10) / 10;
}

function fmtBB(x) {
    return String(roundBB(x));
}

function potShare(pot, pct) {
    return roundBB(pot * pct / 100);
}

function actsFirstPostflop(a, b) {
    return POSTFLOP_ORDER.indexOf(a) < POSTFLOP_ORDER.indexOf(b);
}

/**
 * Preflop line that leads to the flop spot: who opened, who called, who folded.
 * Returns { raiser, caller, limped, actions: [{pos, type, amount?}], invested: {pos: bb}, pot }.
 */
function buildPreflop(hero, villain, stackBB, scenario) {
    const limped = hero === 'SB' && villain === 'BB' && scenario === 'limp';
    const raiser = hero === 'BB' ? villain : hero;
    const caller = raiser === hero ? villain : hero;
    const sizes  = raiser === 'SB' ? SB_OPEN_SIZE_BB : OPEN_SIZE_BB;
    const size   = limped ? 1 : (sizes[stackBB] || 2.5);

    const invested = { SB: 0.5, BB: 1 };
    // TABLE_SEATS is the preflop action order and the caller always sits behind the raiser.
    const actions = TABLE_SEATS.map(pos => {
        if (pos === raiser) {
            invested[pos] = size;
            return { pos, type: limped ? 'limp' : 'raise', amount: size };
        }
        if (pos === caller) {
            if (limped) return { pos, type: 'check' };
            invested[pos] = size;
            return { pos, type: 'call', amount: size };
        }
        return { pos, type: 'fold' };
    });

    const pot = roundBB(Object.values(invested).reduce((sum, bb) => sum + bb, 0));
    return { raiser, caller, limped, actions, invested, pot };
}

function lastFlopAction(view, pos) {
    for (let i = view.flop.length - 1; i >= 0; i--) {
        if (view.flop[i].pos === pos) return view.flop[i];
    }
    return null;
}

function tableCardHtml(card, size, animDelay) {
    const classes = ['pt-card', `pt-card--${size}`];
    if (TABLE_RED_SUITS.has(card.suit)) classes.push('pt-card--red');
    if (animDelay !== null) classes.push('pt-card--deal');
    const style = animDelay === null ? '' : ` style="animation-delay:${animDelay}s"`;
    const rank  = card.rank === 'T' ? '10' : card.rank;
    return `<div class="${classes.join(' ')}"${style}>`
         + `<span class="pt-card-rank">${rank}</span><span class="pt-card-suit">${card.suit}</span></div>`;
}

function tableSeatHtml(view, pos, slot, opts) {
    const role  = pos === view.hero ? 'hero' : pos === view.villain ? 'villain' : 'out';
    const pre   = view.preflop.actions.find(a => a.pos === pos);
    const flop  = lastFlopAction(view, pos);
    const stack = view.stack - (view.preflop.invested[pos] || 0) - ((flop && flop.amount) || 0);

    let cards = '';
    if (role === 'hero') {
        cards = view.heroCards.map((c, i) => tableCardHtml(c, 'hero', opts.animate ? i * 0.1 : null)).join('');
    } else if (role === 'villain' && view.villainCards) {
        cards = view.villainCards.map((c, i) => tableCardHtml(c, 'sm', opts.reveal ? i * 0.1 : null)).join('');
    } else if (role === 'villain') {
        cards = '<div class="pt-card pt-card--sm pt-card--back"></div>'.repeat(2);
    }

    const preLabel = pre.amount && pre.type !== 'call'
        ? `${TABLE_ACTION_LABELS[pre.type]} ${fmtBB(pre.amount)}`
        : TABLE_ACTION_LABELS[pre.type];
    const badge = role === 'out' ? '' : `<span class="pt-role pt-role--${role}">${role === 'hero' ? 'Hero' : 'Villain'}</span>`;
    const classes = ['pt-seat', `pt-seat--${role}`];
    if (view.toAct === pos) classes.push('pt-seat--to-act');
    if (flop && flop.type === 'fold') classes.push('pt-seat--mucked');

    return `<div class="${classes.join(' ')}" style="left:${slot.seat[0]}%;top:${slot.seat[1]}%">`
         + (cards ? `<div class="pt-seat-cards">${cards}</div>` : '')
         + `<div class="pt-pod">`
         +   `<div class="pt-pod-head"><span class="pt-pod-pos">${pos}</span>${badge}</div>`
         +   `<div class="pt-pod-stack">${fmtBB(stack)} bb</div>`
         +   `<div class="pt-pod-pre pt-pod-pre--${pre.type}">${preLabel}</div>`
         + `</div></div>`;
}

function tableBetHtml(action, slot) {
    const style = `left:${slot.bet[0]}%;top:${slot.bet[1]}%`;
    if (!action.amount) {
        return `<div class="pt-bet pt-bet--${action.type}" style="${style}">${TABLE_ACTION_LABELS[action.type]}</div>`;
    }
    const note = action.note ? `<span class="pt-bet-note">${action.note}</span>` : '';
    return `<div class="pt-bet pt-bet--chips" style="${style}">`
         + `<span class="pt-chip"></span><strong>${fmtBB(action.amount)}</strong> bb${note}</div>`;
}

function tableHistoryHtml(view) {
    const step = a => {
        const amount = a.amount ? ` ${fmtBB(a.amount)}bb` : '';
        const note   = a.note ? ` (${a.note})` : '';
        const strong = ['raise', 'bet'].includes(a.type) ? ' pt-hist-step--strong' : '';
        return `<span class="pt-hist-step${strong}"><b>${a.pos}</b> ${TABLE_ACTION_LABELS[a.type].toLowerCase()}${amount}${note}</span>`;
    };
    const preflop = view.preflop.actions.filter(a => a.type !== 'fold').map(step).join('');
    const flop    = view.flop.map(step).join('');
    const turn    = view.toAct ? '<span class="pt-hist-turn">À vous</span>' : '';
    return `<div class="pt-hist-group"><span class="pt-hist-street">Préflop</span>${preflop}</div>`
         + `<div class="pt-hist-group"><span class="pt-hist-street">Flop</span>${flop}${turn}</div>`;
}

let lastTableRender = null;

/**
 * view: { hero, villain, stack, preflop, heroCards, villainCards (null = face down),
 *         board, flop: [{pos, type, amount?, note?}], toAct (pos or null) }
 * opts: { animate: deal animation on hero + board cards, reveal: animation on villain cards }
 */
function renderPokerTable(view, opts = {}) {
    const root = document.getElementById('poker-table');
    if (!root) return;
    lastTableRender = view;

    const slots   = TABLE_COMPACT_QUERY.matches ? TABLE_SLOTS_COMPACT : TABLE_SLOTS;
    const heroIdx = TABLE_SEATS.indexOf(view.hero);
    const board = view.board
        .map((c, i) => tableCardHtml(c, 'board', opts.animate ? (i + 2) * 0.1 : null))
        .join('');

    let html = '<div class="pt-felt"></div>'
             + '<div class="pt-center">'
             +   `<div class="pt-pot"><span class="pt-chip"></span>Pot <strong>${fmtBB(view.preflop.pot)}</strong> bb</div>`
             +   `<div class="pt-board">${board}</div>`
             + '</div>';

    TABLE_SEATS.forEach((pos, idx) => {
        const slot = slots[(idx - heroIdx + TABLE_SEATS.length) % TABLE_SEATS.length];
        html += tableSeatHtml(view, pos, slot, opts);
        const action = lastFlopAction(view, pos);
        if (action) html += tableBetHtml(action, slot);
        if (pos === 'BTN') {
            html += `<div class="pt-dealer" style="left:${slot.dealer[0]}%;top:${slot.dealer[1]}%" title="Dealer">D</div>`;
        }
    });

    root.innerHTML = html;

    const history = document.getElementById('flop-history');
    if (history) history.innerHTML = tableHistoryHtml(view);
}

TABLE_COMPACT_QUERY.addEventListener('change', () => {
    if (lastTableRender) renderPokerTable(lastTableRender);
});

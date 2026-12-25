// ─────────────────────────────────────────────
//  POKER TABLE — 6-max table view shared by the preflop and flop quizzes
// ─────────────────────────────────────────────

// Clockwise around the table, starting with the first seat to act preflop.
const TABLE_SEATS = ['LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const POSTFLOP_ORDER = ['SB', 'BB', 'LJ', 'HJ', 'CO', 'BTN'];

// Anchors in % of the table box. Slot 0 is hero (bottom), then clockwise.
const TABLE_SLOTS = [
    { seat: [50, 83], bet: [50, 63],   dealer: [31, 72] },
    { seat: [10, 62], bet: [27, 56],   dealer: [25, 70] },
    { seat: [15, 24], bet: [25, 38.5], dealer: [27, 24] },
    { seat: [50, 13], bet: [50, 30.5], dealer: [37, 21] },
    { seat: [85, 24], bet: [75, 38.5], dealer: [73, 24] },
    { seat: [90, 62], bet: [73, 56],   dealer: [75, 70] },
];

// Narrow screens: the middle belongs to the board, so side bets stack between the two side seats.
const TABLE_SLOTS_COMPACT = [
    { seat: [50, 83], bet: [50, 63.5], dealer: [30, 73] },
    { seat: [12, 63], bet: [17, 47.1], dealer: [28, 68] },
    { seat: [15, 24], bet: [17, 39.9], dealer: [33, 27] },
    { seat: [50, 13], bet: [50, 29],   dealer: [30, 21] },
    { seat: [85, 24], bet: [83, 39.9], dealer: [67, 27] },
    { seat: [88, 63], bet: [83, 47.1], dealer: [72, 68] },
];

// Same breakpoint as the .pt mobile rules in style.css.
const TABLE_COMPACT_QUERY = window.matchMedia('(max-width: 600px)');

const TABLE_SUITS = ['♠', '♥', '♦', '♣'];
// Four-colour deck: spades black, hearts red, diamonds blue, clubs green (see .pt-card--* in style.css)
const TABLE_SUIT_CLASS = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };

const TABLE_ACTION_LABELS = {
    raise: 'Raise', '3bet': '3bet', allin: 'All-in', limp: 'Limp', call: 'Call', check: 'Check',
    fold: 'Fold', bet: 'Bet', post: 'Blind', wait: 'À parler',
};

// Left out of the history strip: nothing happened yet for these seats, or they just folded.
const TABLE_QUIET_ACTIONS = new Set(['fold', 'post', 'wait']);
const TABLE_AGGRESSIVE_ACTIONS = new Set(['raise', '3bet', 'allin', 'bet']);

function roundBB(x) {
    return Math.round(x * 10) / 10;
}

function fmtBB(x) {
    return String(roundBB(x)).replace('.', ',');
}

function potShare(pot, pct) {
    return roundBB(pot * pct / 100);
}

function actsFirstPostflop(a, b) {
    return POSTFLOP_ORDER.indexOf(a) < POSTFLOP_ORDER.indexOf(b);
}

// ─── Bet sizes ───────────────────────────────
// Display only: the quizzes reason in ranges and in % of pot, never in these amounts.

function openSizeBB(stackBB, fromSB) {
    if (fromSB) return stackBB >= 40 ? 3 : 2.5;
    return stackBB >= 100 ? 2.5 : stackBB >= 40 ? 2.3 : 2;
}

function threeBetSizeBB(openBB, fromBlinds, stackBB) {
    return Math.min(roundBB(openBB * (fromBlinds ? 4 : 3)), stackBB);
}

function isoRaiseSizeBB(stackBB) {
    return stackBB >= 40 ? 3.5 : 3;
}

function sumInvested(invested) {
    return roundBB(Object.values(invested).reduce((sum, bb) => sum + bb, 0));
}

// ─── Preflop lines ───────────────────────────

/**
 * Preflop line that leads to a flop spot: who opened, who called, who folded.
 * Returns { raiser, caller, limped, actions: [{pos, type, amount?}], invested: {pos: bb}, pot }.
 */
function buildPreflop(hero, villain, stackBB, scenario) {
    const limped = hero === 'SB' && villain === 'BB' && scenario === 'limp';
    const raiser = hero === 'BB' ? villain : hero;
    const caller = raiser === hero ? villain : hero;
    const size   = limped ? 1 : openSizeBB(stackBB, raiser === 'SB');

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

    return { raiser, caller, limped, actions, invested, pot: sumInvested(invested) };
}

/**
 * Preflop action in front of hero in a range-quiz scenario, hero still to act.
 * spot: { kind: 'open' | 'vs_open' | 'vs_limp' | 'vs_3bet' | 'limp_vs_raise', villain }
 * villainAllIn: villain's raise is a shove.
 * Returns { actions: [{pos, type, amount?}], invested: {pos: bb}, pot }, one action per seat.
 */
function buildPreflopSpot(hero, spot, stackBB, villainAllIn) {
    const { kind, villain } = spot;
    const heroIdx = TABLE_SEATS.indexOf(hero);
    const heroActedFirst = kind === 'vs_3bet' || kind === 'limp_vs_raise';

    let heroBet = null;
    if (kind === 'vs_3bet')       heroBet = { type: 'raise', amount: openSizeBB(stackBB, hero === 'SB') };
    if (kind === 'limp_vs_raise') heroBet = { type: 'limp', amount: 1 };

    let villainBet = null;
    if (kind === 'vs_limp') {
        villainBet = { type: 'limp', amount: 1 };
    } else if (villain && villainAllIn) {
        villainBet = { type: 'allin', amount: stackBB };
    } else if (kind === 'vs_open') {
        villainBet = { type: 'raise', amount: openSizeBB(stackBB, villain === 'SB') };
    } else if (kind === 'vs_3bet') {
        const fromBlinds = villain === 'SB' || villain === 'BB';
        villainBet = { type: '3bet', amount: threeBetSizeBB(heroBet.amount, fromBlinds, stackBB) };
    } else if (kind === 'limp_vs_raise') {
        villainBet = { type: 'raise', amount: isoRaiseSizeBB(stackBB) };
    }

    const invested = { SB: 0.5, BB: 1 };
    const yetToAct = pos => (invested[pos] ? { pos, type: 'post', amount: invested[pos] } : { pos, type: 'wait' });

    const actions = TABLE_SEATS.map((pos, idx) => {
        if (pos === hero) {
            if (!heroBet) return yetToAct(pos);
            invested[pos] = heroBet.amount;
            return { pos, ...heroBet };
        }
        if (pos === villain) {
            invested[pos] = villainBet.amount;
            return { pos, ...villainBet };
        }
        // Seats behind hero are still in the hand until hero has acted once.
        if (!heroActedFirst && idx > heroIdx) return yetToAct(pos);
        return { pos, type: 'fold' };
    });

    return { actions, invested, pot: sumInvested(invested) };
}

/** Two concrete cards for a starting-hand notation such as 'AKs', 'T9o' or '77'. */
function tableCardsForHand(hand) {
    const first  = Math.floor(Math.random() * 4);
    const second = (first + 1 + Math.floor(Math.random() * 3)) % 4;
    const suited = hand[2] === 's';
    return [
        { rank: hand[0], suit: TABLE_SUITS[first] },
        { rank: hand[1], suit: TABLE_SUITS[suited ? first : second] },
    ];
}

// ─── Rendering ───────────────────────────────

function lastFlopAction(view, pos) {
    for (let i = view.flop.length - 1; i >= 0; i--) {
        if (view.flop[i].pos === pos) return view.flop[i];
    }
    return null;
}

/** What sits on the felt in front of a seat: chips, a check, a fold, or hero's quiz answer. */
function tableSeatBet(view, pos) {
    if (view.street !== 'preflop') return lastFlopAction(view, pos);
    if (pos === view.hero && view.heroAnswer) return view.heroAnswer;
    const amount = view.preflop.invested[pos];
    return amount ? { pos, type: 'bet', amount } : null;
}

function tableCardHtml(card, size, animDelay) {
    const classes = ['pt-card', `pt-card--${size}`, `pt-card--${TABLE_SUIT_CLASS[card.suit]}`];
    if (animDelay !== null) classes.push('pt-card--deal');
    const style = animDelay === null ? '' : ` style="animation-delay:${animDelay}s"`;
    const rank  = card.rank === 'T' ? '10' : card.rank;
    return `<div class="${classes.join(' ')}"${style}>`
         + `<span class="pt-card-index"><span>${rank}</span><span>${card.suit}</span></span>`
         + `<span class="pt-card-big">${rank}</span></div>`;
}

function tablePreflopLabel(view, pre) {
    if (pre.type === 'wait' && pre.pos === view.toAct) return 'À vous';
    const label = TABLE_ACTION_LABELS[pre.type];
    return pre.amount && pre.type !== 'call' ? `${label} ${fmtBB(pre.amount)}` : label;
}

function tableSeatHtml(view, pos, slot, opts) {
    const pre   = view.preflop.actions.find(a => a.pos === pos);
    const flop  = lastFlopAction(view, pos);
    const bet   = tableSeatBet(view, pos);
    const stack = view.stack - (view.preflop.invested[pos] || 0) - ((flop && flop.amount) || 0);

    let role = pre.type === 'fold' ? 'out' : 'live';
    if (pos === view.villain) role = 'villain';
    if (pos === view.hero)    role = 'hero';

    const faceUp = role === 'hero' || (role === 'villain' && Boolean(view.villainCards));

    let cards;
    if (role === 'hero') {
        cards = view.heroCards.map((c, i) => tableCardHtml(c, 'hero', opts.animate ? i * 0.1 : null)).join('');
        if (view.heroLabel) cards += `<span class="pt-hand-label">${view.heroLabel}</span>`;
    } else if (role === 'villain' && view.villainCards) {
        cards = view.villainCards.map((c, i) => tableCardHtml(c, 'sm', opts.reveal ? i * 0.1 : null)).join('');
    } else if (role === 'out') {
        cards = '';
    } else {
        cards = '<div class="pt-card pt-card--sm pt-card--back"></div>'.repeat(2);
    }

    const badge = role === 'hero' || role === 'villain'
        ? `<span class="pt-role pt-role--${role}">${role === 'hero' ? 'Hero' : 'Villain'}</span>`
        : '';
    const classes = ['pt-seat', `pt-seat--${role}`];
    if (faceUp) classes.push('pt-seat--shown');
    if (view.toAct === pos) classes.push('pt-seat--to-act');
    if (bet && bet.type === 'fold') classes.push('pt-seat--mucked');

    return `<div class="${classes.join(' ')}" style="left:${slot.seat[0]}%;top:${slot.seat[1]}%">`
         + (cards ? `<div class="pt-seat-cards">${cards}</div>` : '<div class="pt-avatar"></div>')
         + `<div class="pt-pod">`
         +   `<div class="pt-pod-head"><span class="pt-pod-pos">${pos}</span>${badge}</div>`
         +   `<div class="pt-pod-stack">${fmtBB(stack)} BB</div>`
         +   `<div class="pt-pod-pre pt-pod-pre--${pre.type}">${tablePreflopLabel(view, pre)}</div>`
         + `</div></div>`;
}

function tableBetHtml(action, slot) {
    const style = `left:${slot.bet[0]}%;top:${slot.bet[1]}%`;
    if (!action.amount) {
        const label = action.label || TABLE_ACTION_LABELS[action.type];
        return `<div class="pt-bet pt-bet--${action.type}" style="${style}">${label}</div>`;
    }
    const note = action.note ? `<span class="pt-bet-note">${action.note}</span>` : '';
    return `<div class="pt-bet pt-bet--chips" style="${style}">`
         + `<span class="pt-chip"></span>${fmtBB(action.amount)} BB${note}</div>`;
}

function tableHistoryHtml(view) {
    const step = a => {
        const amount = a.amount ? ` ${fmtBB(a.amount)} BB` : '';
        const note   = a.note ? ` (${a.note})` : '';
        const strong = TABLE_AGGRESSIVE_ACTIONS.has(a.type) ? ' pt-hist-step--strong' : '';
        return `<span class="pt-hist-step${strong}"><b>${a.pos}</b> ${TABLE_ACTION_LABELS[a.type].toLowerCase()}${amount}${note}</span>`;
    };
    const group = (street, body) =>
        `<div class="pt-hist-group"><span class="pt-hist-street">${street}</span>${body}</div>`;

    const preflop = view.preflop.actions.filter(a => !TABLE_QUIET_ACTIONS.has(a.type)).map(step).join('');
    const turn    = view.toAct ? '<span class="pt-hist-turn">À vous</span>' : '';

    if (view.street === 'preflop') {
        const foldedToHero = !preflop && view.preflop.actions.some(a => a.type === 'fold');
        const lead   = foldedToHero ? '<span class="pt-hist-step">Folds jusqu\'à vous</span>' : '';
        const answer = view.heroAnswer
            ? `<span class="pt-hist-step"><b>${view.hero}</b> ${view.heroAnswer.label.toLowerCase()}</span>`
            : '';
        return group('Préflop', lead + preflop + answer + turn);
    }
    return group('Préflop', preflop) + group('Flop', view.flop.map(step).join('') + turn);
}

// table element id -> last { view, opts }, replayed when the layout breakpoint flips
const tableRenders = new Map();

/**
 * view: { street: 'preflop' | 'flop' (default), hero, villain, stack, preflop, heroCards,
 *         villainCards (null = face down), board, flop: [{pos, type, amount?, note?}], toAct (pos or null),
 *         heroLabel (hand notation next to hero's cards), heroAnswer ({pos, type, label}, preflop only) }
 * opts: { animate: deal animation on hero + board cards, reveal: animation on villain cards,
 *         tableId / historyId: target elements (the flop quiz ones by default) }
 */
function renderPokerTable(view, opts = {}) {
    const tableId = opts.tableId || 'poker-table';
    const root = document.getElementById(tableId);
    if (!root) return;
    tableRenders.set(tableId, { view, opts: { ...opts, animate: false, reveal: false } });

    const slots   = TABLE_COMPACT_QUERY.matches ? TABLE_SLOTS_COMPACT : TABLE_SLOTS;
    const heroIdx = TABLE_SEATS.indexOf(view.hero);
    const board = view.board
        .map((c, i) => tableCardHtml(c, 'board', opts.animate ? (i + 2) * 0.1 : null))
        .join('');

    let html = '<div class="pt-felt"></div>'
             + '<div class="pt-center">'
             +   `<div class="pt-board">${board}</div>`
             +   '<div class="pt-pot"><span class="pt-chip"></span><span class="pt-chip pt-chip--alt"></span>'
             +     `Pot : ${fmtBB(view.preflop.pot)} BB</div>`
             + '</div>';

    TABLE_SEATS.forEach((pos, idx) => {
        const slot = slots[(idx - heroIdx + TABLE_SEATS.length) % TABLE_SEATS.length];
        html += tableSeatHtml(view, pos, slot, opts);
        const bet = tableSeatBet(view, pos);
        if (bet) html += tableBetHtml(bet, slot);
        if (pos === 'BTN') {
            html += `<div class="pt-dealer" style="left:${slot.dealer[0]}%;top:${slot.dealer[1]}%" title="Dealer">D</div>`;
        }
    });

    root.innerHTML = html;

    const history = document.getElementById(opts.historyId || 'flop-history');
    if (history) history.innerHTML = tableHistoryHtml(view);
}

TABLE_COMPACT_QUERY.addEventListener('change', () => {
    tableRenders.forEach(({ view, opts }) => renderPokerTable(view, opts));
});

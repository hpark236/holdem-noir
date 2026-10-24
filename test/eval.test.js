// Hand evaluator unit tests.
const { evaluate5, best7, compareEval, handName } = require('../server.js');

let failed = 0;
function eq(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) { failed++; console.error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`); }
}
function gt(a, b, label) {
  if (compareEval(a, b) <= 0) { failed++; console.error(`FAIL ${label}: ${JSON.stringify(a)} should beat ${JSON.stringify(b)}`); }
}
const c = (r, s) => ({ r, s });

// categories
eq(evaluate5([c(14,0),c(13,0),c(12,0),c(11,0),c(10,0)])[0], 8, 'royal flush cat');
eq(handName(evaluate5([c(14,0),c(13,0),c(12,0),c(11,0),c(10,0)])), 'Royal Flush', 'royal name');
eq(evaluate5([c(5,1),c(4,1),c(3,1),c(2,1),c(14,1)]), [8,5], 'steel wheel');
eq(evaluate5([c(9,0),c(9,1),c(9,2),c(9,3),c(2,0)]).slice(0,2), [7,9], 'quads');
eq(evaluate5([c(9,0),c(9,1),c(9,2),c(4,3),c(4,0)]), [6,9,4], 'full house');
eq(evaluate5([c(13,2),c(10,2),c(7,2),c(4,2),c(2,2)])[0], 5, 'flush');
eq(evaluate5([c(8,0),c(7,1),c(6,2),c(5,3),c(4,0)]), [4,8], 'straight');
eq(evaluate5([c(14,0),c(2,1),c(3,2),c(4,3),c(5,0)]), [4,5], 'wheel');
eq(evaluate5([c(7,0),c(7,1),c(7,2),c(13,3),c(2,0)]), [3,7,13,2], 'trips');
eq(evaluate5([c(13,0),c(13,1),c(9,2),c(9,3),c(5,0)]), [2,13,9,5], 'two pair');
eq(evaluate5([c(11,0),c(11,1),c(9,2),c(7,3),c(5,0)]), [1,11,9,7,5], 'pair');
eq(evaluate5([c(14,0),c(12,1),c(9,2),c(7,3),c(5,0)]), [0,14,12,9,7,5], 'high card');

// ordering
gt(evaluate5([c(2,0),c(3,0),c(4,0),c(5,0),c(6,0)]), evaluate5([c(14,0),c(14,1),c(14,2),c(14,3),c(2,0)]), 'SF > quads');
gt(evaluate5([c(14,0),c(14,1),c(14,2),c(2,3),c(2,0)]), evaluate5([c(13,0),c(13,1),c(13,2),c(14,3),c(14,1)]), 'AA over 22 > KK over AA');
gt(evaluate5([c(6,0),c(7,1),c(8,2),c(9,3),c(10,0)]), evaluate5([c(14,0),c(2,1),c(3,2),c(4,3),c(5,0)]), 'T-high straight > wheel');
gt(evaluate5([c(14,0),c(13,1),c(9,2),c(7,3),c(5,0)]), evaluate5([c(14,1),c(12,1),c(11,2),c(7,0),c(5,1)]), 'kicker decides');

// best7: pocket pair + board pair -> two pair; flush on board vs better flush in hand
const b7 = best7([c(14,0),c(14,1),c(9,2),c(9,3),c(5,0),c(2,1),c(3,2)]);
eq(b7.slice(0,3), [2,14,9], 'best7 two pair aces and nines');
const boardFlush = [c(13,2),c(10,2),c(7,2),c(4,2),c(2,2)];
const withAce = best7(boardFlush.concat([c(14,2),c(3,0)]));
eq(withAce[0] === 5 && withAce[1] === 14, true, 'best7 upgrades flush with ace');

// split-pot equality
const board = [c(14,0),c(13,1),c(12,2),c(11,3),c(10,0)];
eq(compareEval(best7(board.concat([c(2,0),c(3,1)])), best7(board.concat([c(4,2),c(5,3)]))), 0, 'board plays -> tie');

// names
eq(handName([6,13,2]), 'Full House, Kings over Twos', 'boat name');
eq(handName([2,14,4,9]), 'Two Pair, Aces and Fours', 'two pair name');
eq(handName([1,6,14,9,5]), 'Pair of Sixes', 'pair name');

if (failed) { console.error(`${failed} evaluator test(s) failed`); process.exit(1); }
console.log('eval.test.js: all evaluator tests passed');

// Shared six-reel cascade simulation. Each cell stores its symbol and ball value.
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.RtpCascadeSim = api;
})(typeof self !== "undefined" ? self : globalThis, function (root) {
  "use strict";

  var RtpEngine = root.RtpEngine || (typeof require === "function" ? require("./engine.js") : null);
  if (!RtpEngine) throw new Error("engine.js must load before cascade-engine.js");
  var hmacSha256Hex = RtpEngine.require("hash.js").hmacSha256Hex;
  var decimal = RtpEngine.require("decimal-utils.js");
  var round2 = decimal.round2;

  function create(cfg) {
    var regular = Object.keys(cfg.paytableHundredths);
    regular.forEach(function (symbol) {
      cfg.paytableHundredths[symbol].forEach(function (tier) {
        if (!Number.isInteger(tier[1])) throw new Error("Payout must be whole hundredths");
      });
    });
    var ladder = {};
    if (cfg.upgrade) {
      ["base", "free"].forEach(function (mode) {
        var values = cfg.multTables[mode].map(function (entry) { return entry[0]; });
        values = Array.from(new Set(values)).sort(function (a, b) { return a - b; });
        var next = {};
        for (var i = 0; i + 1 < values.length; i += 1) next[values[i]] = values[i + 1];
        ladder[mode] = next;
      });
    }

    function makeDraw(serverSeed, clientSeed, nonce) {
      var cursor = 0;
      var bytes = [];
      var index = 0;
      function nextByte() {
        if (index >= bytes.length) {
          var hex = hmacSha256Hex(serverSeed, clientSeed + ":" + nonce + ":" + cursor);
          bytes = new Array(hex.length / 2);
          for (var i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
          index = 0;
          cursor += 1;
        }
        return bytes[index++];
      }
      function nextFloat() {
        var value = 0;
        for (var i = 0; i < 4; i += 1) value += nextByte() / Math.pow(256, i + 1);
        return value;
      }
      function multValue(table) {
        var total = 0;
        for (var i = 0; i < table.length; i += 1) total += table[i][1];
        var value = nextFloat() * total;
        var cumulative = 0;
        for (var j = 0; j < table.length; j += 1) {
          cumulative += table[j][1];
          if (value < cumulative) return table[j][0];
        }
        return table[table.length - 1][0];
      }
      return { nextFloat: nextFloat, multValue: multValue };
    }

    function playSpin(draw, free) {
      var mode = free ? "free" : "base";
      var strips = cfg.strips[mode];
      var table = cfg.multTables[mode];
      var pointers = new Array(6);
      var cols = new Array(6);
      var reel;
      for (reel = 0; reel < 6; reel += 1) pointers[reel] = Math.floor(draw.nextFloat() * strips[reel].length);
      function fillColumn(index) {
        var col = cols[index];
        var strip = strips[index];
        while (col.length < 5) {
          var symbol = strip[pointers[index] % strip.length];
          pointers[index] += 1;
          col.push({ symbol: symbol, value: symbol === "M" ? draw.multValue(table) : 0 });
        }
      }
      for (reel = 0; reel < 6; reel += 1) {
        cols[reel] = [];
        fillColumn(reel);
      }
      var rawHundredths = 0;
      for (;;) {
        var counts = {};
        for (reel = 0; reel < 6; reel += 1) {
          for (var row = 0; row < 5; row += 1) {
            var symbol = cols[reel][row].symbol;
            counts[symbol] = (counts[symbol] || 0) + 1;
          }
        }
        var winners = {};
        var any = false;
        for (var s = 0; s < regular.length; s += 1) {
          var name = regular[s];
          var count = counts[name] || 0;
          if (count < 8) continue;
          var tiers = cfg.paytableHundredths[name];
          var payout = 0;
          for (var t = 0; t < tiers.length; t += 1) {
            if (count >= tiers[t][0]) payout = tiers[t][1];
          }
          rawHundredths += payout;
          winners[name] = true;
          any = true;
        }
        if (!any) break;
        for (reel = 0; reel < 6; reel += 1) {
          cols[reel] = cols[reel].filter(function (cell) { return !winners[cell.symbol]; });
          fillColumn(reel);
        }
        if (cfg.upgrade) {
          var probability = free && cfg.upgrade.freeP !== null ? cfg.upgrade.freeP : cfg.upgrade.baseP;
          if (probability > 0) {
            var nextValues = ladder[mode];
            for (reel = 0; reel < 6; reel += 1) {
              for (var r = 0; r < 5; r += 1) {
                var cell = cols[reel][r];
                if (cell.symbol === "M" && draw.nextFloat() < probability &&
                    nextValues[cell.value] !== undefined) cell.value = nextValues[cell.value];
              }
            }
          }
        }
      }
      var multSum = 0;
      var scatterCount = 0;
      for (reel = 0; reel < 6; reel += 1) {
        for (var row2 = 0; row2 < 5; row2 += 1) {
          var finalCell = cols[reel][row2];
          if (finalCell.symbol === "M") multSum += finalCell.value;
          if (finalCell.symbol === "S") scatterCount += 1;
        }
      }
      return { rawHundredths: rawHundredths, multSum: multSum, scatterCount: scatterCount };
    }

    function playRound(serverSeed, clientSeed, nonce, buy) {
      var spins = [];
      var pending = buy ? cfg.buy.freeSpins : 0;
      var triggered = false;
      var spin;
      if (!buy) {
        spin = playSpin(makeDraw(serverSeed, clientSeed, nonce), false);
        spin.free = false;
        spin.appliedMult = spin.multSum || 1;
        triggered = spin.scatterCount >= cfg.freeSpin.trigger;
        spins.push(spin);
        if (triggered) pending = cfg.freeSpin.award;
      }
      var freeSpinCount = 0;
      var accumulated = 0;
      while (pending > 0) {
        pending -= 1;
        spin = playSpin(makeDraw(serverSeed, clientSeed, nonce + spins.length), true);
        spin.free = true;
        freeSpinCount += 1;
        if (spin.rawHundredths > 0) accumulated += spin.multSum;
        spin.appliedMult = accumulated || 1;
        if (spin.scatterCount >= cfg.freeSpin.retrigger) {
          pending = Math.min(pending + cfg.freeSpin.retriggerAward, cfg.freeSpin.cap - freeSpinCount);
        }
        spins.push(spin);
      }
      return { spins: spins, triggered: triggered, freeSpinCount: freeSpinCount };
    }

    function settleRound(round, betAmount, rtp, options) {
      var spinWins = [];
      var totalCents = BigInt(0);
      var bet = decimal.decimalFromNumber(betAmount);
      var effectiveRtp = decimal.decimalFromNumber(rtp);
      var nativeHundredths = decimal.decimalMultiply(
        decimal.decimalFromNumber(cfg.nativeRtp), decimal.decimalFromNumber(100));
      for (var i = 0; i < round.spins.length; i += 1) {
        var spin = round.spins[i];
        var numerator = decimal.decimalMultiply(
          decimal.decimalMultiply(decimal.decimalFromNumber(spin.rawHundredths),
            decimal.decimalFromNumber(spin.appliedMult)), bet);
        numerator = decimal.decimalMultiply(numerator, effectiveRtp);
        var cents = decimal.decimalDivideToCents(numerator, nativeHundredths);
        spinWins.push(Number(cents) / 100);
        totalCents += cents;
      }
      var maxMultiplier = options && options.maxWinMultiplier !== undefined
        ? options.maxWinMultiplier : cfg.maxWinMultiplier;
      var capCents = decimal.decimalDivideToCents(
        decimal.decimalMultiply(decimal.decimalFromNumber(maxMultiplier), bet),
        decimal.decimalFromNumber(1));
      var win = Number(totalCents > capCents ? capCents : totalCents) / 100;
      return { win: win, spinWins: spinWins };
    }

    function simulateOneUnit(serverSeed, clientSeed, nonce, params) {
      var buy = params.mode === "buy";
      var round = playRound(serverSeed, clientSeed, nonce * (1 + cfg.freeSpin.cap), buy);
      var invested = buy ? cfg.buy.stakeMultiplier * params.betAmount : params.betAmount;
      var win = settleRound(round, params.betAmount, params.rtp).win;
      return { invested: invested, win: win, profit: round2(win - invested) };
    }

    RtpEngine.GAME_REGISTRY[cfg.gameCode] = {
      classification: "A", simulateOneUnit: simulateOneUnit, defaultParams: { mode: "spin" },
    };
    return { GAME_CODE: cfg.gameCode, NATIVE_RTP: cfg.nativeRtp,
      playRound: playRound, settleRound: settleRound, simulateOneUnit: simulateOneUnit };
  }

  return { create: create };
});

// Monster Party RTP simulation page. Each simulated bet is one ordinary round.
(function () {
  "use strict";

  var P = window.RtpSimPage;
  var el = P.el;
  var betInput = el("bet-amount");
  var rtpInput = el("rtp-setting");

  var validate = function () {
    var bet = P.fieldNumber(betInput, el("bet-amount-error"), { positive: true, integer: true, max: P.MAX_BET_AMOUNT });
    var rtp = P.validateRtpField(rtpInput, el("rtp-setting-error"), "MONSTER_PARTY");
    if (bet === null || rtp === null) return null;
    return { betAmount: bet, rtp: rtp };
  };

  el("run-button").addEventListener("click", function () {
    var fields = validate();
    if (!fields) return;
    var config = {
      gameCode: "MONSTER_PARTY",
      count: P.SIMULATION_COUNT,
      betAmount: fields.betAmount,
      rtp: fields.rtp,
      params: { mode: "spin" },
    };
    P.runSimulation(config, function (result) {
      P.renderStandardResult(config, result);
    });
  });

  [betInput, rtpInput].forEach(function (input) {
    input.addEventListener("input", validate);
  });
})();

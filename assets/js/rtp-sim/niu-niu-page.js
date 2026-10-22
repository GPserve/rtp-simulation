// Niu Niu RTP simulation page.
(function () {
  "use strict";

  var P = window.RtpSimPage;
  var el = P.el;
  var betInput = el("bet-amount");
  var rtpInput = el("rtp-setting");

  var validate = function () {
    var bet = P.fieldNumber(betInput, el("bet-amount-error"), {
      positive: true, integer: true, max: P.MAX_BET_AMOUNT,
    });
    var rtp = P.validateRtpField(rtpInput, el("rtp-setting-error"), "NIU_NIU");
    if (bet === null || rtp === null) return null;
    return { betAmount: bet, rtp: rtp };
  };

  el("run-button").addEventListener("click", function () {
    var fields = validate();
    if (!fields) return;
    var config = {
      gameCode: "NIU_NIU",
      count: P.SIMULATION_COUNT,
      betAmount: fields.betAmount,
      rtp: fields.rtp,
      params: {},
    };
    P.runSimulation(config, function (result) {
      P.renderStandardResult(config, result, {
        theoreticalValue: RtpSim.engine.require("paytables/niu-niu.js")
          .niuNiuExpectedRtp(config.betAmount, config.rtp),
        theoreticalLabel: "Expected RTP (after payout rounding)",
      });
    });
  });

  [betInput, rtpInput].forEach(function (input) {
    input.addEventListener("input", validate);
  });
})();

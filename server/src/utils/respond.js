/**
 * server/src/utils/respond.js
 * Success responses always carry `success: true` (SRS FR-SYS-02, EIR-API-2; CR-05).
 */

function sendSuccess(res, data = {}, status = 200) {
  return res.status(status).json({ success: true, ...data });
}

module.exports = { sendSuccess };

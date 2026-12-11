/**
 * server/src/controllers/shareController.js
 * POST /tasks/:id/share, DELETE /tasks/:id/share, DELETE /shares/:token,
 * GET /shares/:token, GET /shares/:token/download (SRS FR-SHR-01…04, §6.2.1).
 */

const { HttpError } = require('../utils/httpError');
const { sendSuccess } = require('../utils/respond');
const { streamFile } = require('../utils/download');
const { limitsFor } = require('../config/plans');
const { findOwnedTask, notFound } = require('../services/taskService');
const {
  createShareLink,
  findShare,
  toPublicShare,
  countDownload,
  revokeShare,
  revokeTaskShares,
} = require('../services/shareService');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Share pages carry the token in their address: keep it out of referrers and search engines. */
function privateLinkHeaders(res) {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

function createShareController({ db, storage, config }) {
  async function ownTask(req) {
    if (!UUID.test(req.params.id)) throw notFound();
    const task = await findOwnedTask(
      db,
      { column: 'owner_user_id', id: req.user.id },
      req.params.id
    );
    if (!task) throw notFound();
    return task;
  }

  async function create(req, res) {
    if (!limitsFor(req.user.plan).shareLinks) {
      throw new HttpError(403, 'PLAN_UPGRADE_REQUIRED', 'Share links are not part of your plan.');
    }
    const task = await ownTask(req);
    const { token, expiresAt } = await createShareLink(db, { task, userId: req.user.id });
    req.log?.info({ taskId: task.id }, 'share link created');
    sendSuccess(
      res,
      {
        share: {
          token,
          url: `${config.clientUrl.replace(/\/+$/, '')}/s/${token}`,
          expiresAt: expiresAt.toISOString(),
        },
      },
      201
    );
  }

  async function stopSharing(req, res) {
    const task = await ownTask(req);
    await revokeTaskShares(db, task.id);
    res.status(204).end();
  }

  async function revoke(req, res) {
    await revokeShare(db, { token: req.params.token, userId: req.user.id });
    res.status(204).end();
  }

  async function show(req, res) {
    privateLinkHeaders(res);
    res.setHeader('Cache-Control', 'no-store');
    const share = await findShare(db, req.params.token);
    sendSuccess(res, { share: toPublicShare(share) });
  }

  async function download(req, res) {
    privateLinkHeaders(res);
    if (!storage) {
      throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'Downloads are not available right now.');
    }
    const share = await findShare(db, req.params.token);
    await countDownload(db, share.id);
    await streamFile(res, storage, share);
  }

  return { create, stopSharing, revoke, show, download };
}

module.exports = { createShareController };

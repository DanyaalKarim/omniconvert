/**
 * server/src/routes/toolRoutes.js
 * GET /tools and GET /tools/:slug (SRS FR-SYS-06, §6.2.1).
 */

const express = require('express');
const tools = require('../controllers/toolController');

function createToolRouter() {
  const router = express.Router();
  router.get('/tools', tools.list);
  router.get('/tools/:slug', tools.show);
  return router;
}

module.exports = { createToolRouter };

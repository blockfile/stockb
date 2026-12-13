'use strict';

// GET /top-stocks: the ten stocks given away most so far, by dollar value.
//
//   { "data": [{ "ticker", "name", "token", "shares", "nvdaValue", "usd", "holders" }], ... }
//
// `shares` is the total amount of that stock sent, `holders` how many distinct
// wallets were paid in it, `usd` the NVDA it stood for at today's NVDA price
// (null if that price is unavailable). See services/topstocks.js.

const express = require('express');
const { getTopStocks } = require('../services/topstocks');

const router = express.Router();

/** Pure: the rows -> the response body. `data` is what the StockB site reads. */
function presentTopStocks(rows) {
  return { data: rows, stocks: rows, updatedAt: new Date().toISOString() };
}

router.get('/top-stocks', async (req, res) => {
  try {
    res.json(presentTopStocks(await getTopStocks()));
  } catch (err) {
    // A 502 gives the site's panel its Retry state; an empty 200 would read as
    // "nothing given away yet".
    console.warn('[stockb] top stocks unavailable:', err.message);
    res.status(502).json({ error: 'top stocks unavailable' });
  }
});

module.exports = { router, presentTopStocks };

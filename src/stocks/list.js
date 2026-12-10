'use strict';

// The stocks a holder can be paid in: every equity pons offers as a launch pair.
//
// Copied from pons's own app (its pair-asset list, ponsfamily.com, 2026-12-10).
// Pons only lists stocks it can route to, and every address here was checked on
// chain 4663: each one has the bytecode every genuine Robinhood tokenized stock
// shares (src/evm/tokens.js). The bot checks that again before buying, because
// at least five impostor NVDA tokens exist and a symbol proves nothing.
//
// Being on this list does not mean a stock can be bought: 12 of the 80 had no
// Uniswap v3 route from NVDA when the list was copied. The cycle finds a route
// at payout time and moves holders of an unbuyable stock to their next one.

const ROWS = [
  ['NVDA', '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec', "NVIDIA"],
  ['SPCX', '0x4a0e65a3eccec6dbe60ae065f2e7bb85fae35eea', "SpaceX Class A"],
  ['GOOGL', '0x2e0847e8910a9732eb3fb1bb4b70a580adad4fe3', "Alphabet Class A"],
  ['TSLA', '0x322f0929c4625ed5bad873c95208d54e1c003b2d', "Tesla"],
  ['GME', '0x1b0e319c6a659f002271b69db8a7df2f911c153e', "GameStop"],
  ['AAPL', '0xaf3d76f1834a1d425780943c99ea8a608f8a93f9', "Apple"],
  ['SPY', '0x117cc2133c37b721f49de2a7a74833232b3b4c0c', "SPDR S&P 500 ETF"],
  ['SNDK', '0xb90a19ff0af67f7779aff50a882a9cff42446400', "SanDisk"],
  ['AMD', '0x86923f96303d656e4aa86d9d42d1e57ad2023fdc', "Advanced Micro Devices"],
  ['AMZN', '0x12f190a9f9d7d37a250758b26824b97ce941bf54', "Amazon"],
  ['MSFT', '0xe93237c50d904957cf27e7b1133b510c669c2e74', "Microsoft"],
  ['META', '0xc0d6457c16cc70d6790dd43521c899c87ce02f35', "Meta Platforms"],
  ['CRCL', '0xdf0992e440dd0be65bd8439b609d6d4366bf1cb5', "Circle Internet Group"],
  ['COIN', '0x6330d8c3178a418788df01a47479c0ce7ccf450b', "Coinbase"],
  ['MU', '0xff080c8ce2e5feadaca0da81314ae59d232d4afd', "Micron Technology"],
  ['PLTR', '0x894e1ec2d74ffe5aef8dc8a9e84686accb964f2a', "Palantir Technologies"],
  ['TTWO', '0x5e81213613b6b86eab4c6c50d718d34359459786', "Take-Two Interactive"],
  ['RIVN', '0xb1bf26c1d20ff267a4f93550d1e0d06ac40a114b', "Rivian Automotive"],
  ['COST', '0x4ea005168d7f09a7a0ba9d1def21a479950e44c2', "Costco"],
  ['DJT', '0x1d11f0496982706c5e14a514d4e79f2e6bde4516', "Trump Media & Technology Group"],
  ['MSTR', '0xec262a75e413fafd0df80480274532c79d42da09', "Strategy"],
  ['QQQ', '0xd5f3879160bc7c32ebb4dc785f8a4f505888de68', "Invesco QQQ"],
  ['RDDT', '0x05b37fb53a299a1b874a619e1c4c404d52c36f4c', "Reddit"],
  ['HIMS', '0xccee82fe024c36fa15e1005ede3e9e4787e23d09', "Hims & Hers Health"],
  ['BB', '0x48e39e56acdba37b09020c0b734a613c9a2f100a', "BlackBerry"],
  ['GLD', '0xc9a981fee1f9dec688bb123ccdecc63d0debfc4e', "SPDR Gold Shares"],
  ['LLY', '0x8005d266423c7ea827372c9c864491e5786600ea', "Eli Lilly"],
  ['WYFI', '0x9e7abd3c9139d14e4c86dce0e455aab7a0c2fb3e', "WhiteFiber"],
  ['TSM', '0x58ffe4a942d3885baa22d7520691f611ef09e7aa', "Taiwan Semiconductor"],
  ['RBLX', '0xf0c4bf4c582cb3836e98394b1d4e7b7281101be8', "Roblox"],
  ['SKHY', '0x84cab63bc87912e71ad199ff14a0ba45de68fef8', "SK hynix"],
  ['DELL', '0x941ae714ec6d8130c7b75d67160ca08f1e7d11dd', "Dell"],
  ['USO', '0xa30fa36db767ad9ed3f7a60fc79526fb4d56d344', "United States Oil Fund"],
  ['SNAP', '0xf6589f11bc40b669e584073f428b05562f568733', "Snap"],
  ['LULU', '0x4e62068525ab11fe768e29dfd00ef909b9803016', "Lululemon"],
  ['FIG', '0x41f4267525a8aff329540ef24fd83d9044758b33', "Figma"],
  ['MRNA', '0x43b07d15ce533bec5476d70c22a78a1b2b662155', "Moderna"],
  ['PFE', '0x7066a64c24e4206cd62e83bf198c1e7eb361f51e', "Pfizer"],
  ['MRVL', '0x62fd0668e10d8b72339be2dcf7643001688ff13b', "Marvell Technology"],
  ['JNJ', '0x03dfbbe0ac4e7bcdafd08ed41a400326b77d8c80', "Johnson & Johnson"],
  ['AMC', '0x05a3d1cd21d0c88145e82600e62e7e496e0f222b', "AMC Entertainment"],
  ['SGOV', '0x92fd66527192e3e61d4ddd13322aa222de86f9b5', "iShares 0-3 Month Treasury Bond ETF"],
  ['BABA', '0xad25ac6c84d497db898fa1e8387bf6af3532a1c4', "Alibaba Group"],
  ['INDA', '0xacef2e09adb47ad6abebad9ff06689e60615c2b6', "iShares MSCI India ETF"],
  ['IBM', '0x980dcf6766fa79f5cf0c4aadb3ab477ff15a9619', "IBM"],
  ['NFLX', '0xe0444ef8bf4ed74f74fd73686e2ddf4c1c5591e8', "Netflix"],
  ['BULL', '0xcef9027c7d6985b85f0ba431125073529a947a68', "Webull Corporation"],
  ['NU', '0x408c14038a04f7bd235329e26d2bf569ee20e250', "Nu Holdings"],
  ['SLV', '0x411efb0e7f985935daec3d4c3ebaea0d0ad7d89f', "iShares Silver Trust"],
  ['SHOP', '0xf53f66751b1eff985311b693531e3290f600c410', "Shopify"],
  ['BE', '0x822cc93ffd030293e9842c30bbd678f530701867', "Bloom Energy"],
  ['F', '0x25c288e6d899b9bc30160965ad9644c67e73be0c', "Ford Motor"],
  ['UPS', '0xf23250dac154d05bb671cb0d0ebef3c635c79ce2', "United Parcel Service"],
  ['INTC', '0xc72b96e0e48ecd4dc75e1e45396e26300bc39681', "Intel"],
  ['SNOW', '0xba0cab75495255d0cb58e22b648bfed4ecd1f47e', "Snowflake"],
  ['BA', '0x4d21483a44bf67a86b77e3da301411880797d452', "Boeing"],
  ['LMT', '0x329fcaceb9ad6f9580dd5f643fed0646900d043c', "Lockheed Martin"],
  ['EWY', '0x7f0abef0c07280f82c6a08ead09ded6bae2c13fc', "iShares MSCI South Korea ETF"],
  ['CEG', '0xae517a2903e68bd929dfd15be875f8369d53e94a', "Constellation Energy"],
  ['RCAT', '0xfde6b5d9bb419b10c23268c74e369abff39c0460', "Red Cat Holdings"],
  ['RKLB', '0x3b14c39e89d60d627b42a1a4ca45b5bb45fc12e2', "Rocket Lab"],
  ['QUBT', '0x59818904ab4ce163b3ce4ffb64f2d6ca02c434b4', "Quantum Computing"],
  ['NET', '0x116f00968269b7bfbad4109ce591d6e74c0601d4', "Cloudflare"],
  ['AVGO', '0x156e175dd063a8ce274c50654ef40e0032b3fbcf', "Broadcom"],
  ['ORCL', '0xb0992820e760d836549ba69bc7598b4af75dee03', "Oracle"],
  ['NBIS', '0x9d9c6684f596f66a64c030b93a886d51fd4d7931', "Nebius Group"],
  ['DDOG', '0x27c99fbde9d0d2aa4f4bfb4943f237843ddf6958', "Datadog"],
  ['PENG', '0x9b23573b156b52565012f5ce02cdf60afbaa70be', "Penguin Solutions"],
  ['SOXX', '0x75742c18bc1f1c5c5f448f4c9d9c6f66dafaaa38', "iShares Semiconductor ETF"],
  ['P', '0x1cdad396db64bda184d5182a97dd9b3c62100b7d', "Everpure"],
  ['BMNR', '0x9a7842eded60b0fe1e03eec342c82a397c821ed0', "BitMine Immersion Technologies"],
  ['UBER', '0xbd335aa5a1693f0121a5c0ef18a080e9958da78b', "Uber"],
  ['MCD', '0x2fdaa4604f10f4ae7f66fa48a174bcd25b1ece20', "McDonald's"],
  ['JPM', '0x07c44da0848960bff894f17584db8b2f60b2409e', "JPMorgan Chase"],
  ['DIS', '0x501b1b3b79750313ad2c4cccd08586c4c17d7283', "Disney"],
  ['PYPL', '0xa45abdc77918f7b9199b022eee400c0bc5712bd2', "PayPal"],
  ['V', '0x9bff87700337babf5099e99f322f888dafb1d551', "Visa"],
  ['GDX', '0xbdfa7a06458aa26b8e736e0fc87ad37c3bb8ac2e', "VanEck Gold Miners ETF"],
  ['ANT', '0xbbb6c29bcc3a1028a2b54310df73f4f7a3bcb373', "Anthropic Class A"],
  ['TTEQ', '0x80e10255a83b257f5a8674d363f547842aa53b8e', "T. Rowe Price Technology ETF"],
];

const PONS_STOCKS = Object.freeze(
  ROWS.map(([symbol, address, name]) => Object.freeze({ symbol, address, name, decimals: 18 }))
);

/**
 * The approved stocks, optionally narrowed to a comma-separated symbol list
 * (STOCKS). An unknown symbol throws: a typo would otherwise quietly stop paying
 * everyone who holds that stock.
 */
function resolveStocks(filter) {
  const wanted = String(filter || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (wanted.length === 0) return [...PONS_STOCKS];
  const bySymbol = new Map(PONS_STOCKS.map((s) => [s.symbol.toUpperCase(), s]));
  const unknown = wanted.filter((s) => !bySymbol.has(s));
  if (unknown.length) throw new Error(`STOCKS names symbols pons does not list: ${unknown.join(', ')}`);
  return wanted.map((s) => bySymbol.get(s));
}

module.exports = { PONS_STOCKS, resolveStocks };

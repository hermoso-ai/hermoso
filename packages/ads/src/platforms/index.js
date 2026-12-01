import meta from './meta.js';
import googleAds from './google-ads.js';
import microsoftAds from './microsoft-ads.js';
import linkedinAds from './linkedin-ads.js';
import tiktokAds from './tiktok-ads.js';
import redditAds from './reddit-ads.js';
import pinterestAds from './pinterest-ads.js';
import snapchatAds from './snapchat-ads.js';
import xAds from './x-ads.js';
import openaiAds from './openai-ads.js';
import appleAds from './apple-ads.js';
import amazonAds from './amazon-ads.js';
import applovinAds from './applovin-ads.js';
import outbrainAds from './outbrain-ads.js';
import taboolaAds from './taboola-ads.js';
import tradeDesk from './trade-desk.js';

export const PLATFORMS = Object.freeze(Object.fromEntries([
  meta, googleAds, microsoftAds, linkedinAds, tiktokAds, redditAds, pinterestAds, snapchatAds,
  xAds, openaiAds, appleAds, amazonAds, applovinAds, outbrainAds, taboolaAds, tradeDesk,
].map((p) => [p.id, p])));

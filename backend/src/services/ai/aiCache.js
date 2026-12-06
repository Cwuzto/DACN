/**
 * In-Memory LRU + TTL Cache for Academic AI Suite & Prompt Caching.
 * Uses SHA-256 hash of normalized payloads to key cached AI results.
 * Bounded by `maxEntries` to protect local machine RAM.
 */

const crypto = require('crypto');

const DEFAULT_CACHE_TTL_MS = parseInt(process.env.AI_CACHE_TTL_MS, 10) || (15 * 60 * 1000);
const DEFAULT_MAX_ENTRIES = parseInt(process.env.AI_CACHE_MAX_ENTRIES, 10) || 500;

class AICache {
  /**
   * @param {number} [defaultTtlMs] Default TTL in milliseconds
   * @param {number} [maxEntries] Maximum cached entries before LRU eviction
   */
  constructor(defaultTtlMs = DEFAULT_CACHE_TTL_MS, maxEntries = DEFAULT_MAX_ENTRIES) {
    this.cache = new Map();
    this.defaultTtlMs = defaultTtlMs;
    this.maxEntries = Math.max(10, Number(maxEntries) || DEFAULT_MAX_ENTRIES);
    this.hits = 0;
    this.misses = 0;
  }

  /**
   * Normalize prompt string by collapsing redundant whitespace and trimming.
   * @param {any} text
   * @param {object} [options]
   * @param {boolean} [options.lowercase]
   * @returns {string}
   */
  normalizePromptText(text, options = {}) {
    if (typeof text !== 'string') return '';
    let normalized = text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (options.lowercase) {
      normalized = normalized.toLowerCase();
    }
    return normalized;
  }

  /**
   * Generate SHA-256 hash key for given prefix and payload
   * @param {string} prefix
   * @param {any} payload
   * @returns {string}
   */
  generateKey(prefix, payload) {
    const rawString = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
    const hash = crypto.createHash('sha256').update(rawString).digest('hex');
    return `${prefix}:${hash}`;
  }

  /**
   * Retrieve cached data if not expired (updates LRU recency)
   * @param {string} prefix
   * @param {any} payload
   * @returns {any | null}
   */
  get(prefix, payload) {
    const key = this.generateKey(prefix, payload);
    const entry = this.cache.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      this.misses += 1;
      return null;
    }

    // Refresh LRU insertion order
    this.cache.delete(key);
    this.cache.set(key, entry);
    this.hits += 1;

    return entry.data;
  }

  /**
   * Store data in cache with an expiration time and LRU eviction
   * @param {string} prefix
   * @param {any} payload
   * @param {any} data
   * @param {number} [ttlMs] Custom TTL in milliseconds
   */
  set(prefix, payload, data, ttlMs) {
    const key = this.generateKey(prefix, payload);
    const ttl = typeof ttlMs === 'number' && ttlMs > 0 ? ttlMs : this.defaultTtlMs;

    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(key, {
      data,
      expiresAt: Date.now() + ttl,
    });
  }

  /**
   * Clear all cached items (useful for testing or cache resets)
   */
  clear() {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
  }

  /**
   * Get current number of items in cache
   * @returns {number}
   */
  size() {
    return this.cache.size;
  }

  /**
   * Get cache statistics
   */
  getStats() {
    return {
      size: this.cache.size,
      maxEntries: this.maxEntries,
      defaultTtlMs: this.defaultTtlMs,
      hits: this.hits,
      misses: this.misses,
    };
  }
}

const aiCache = new AICache();
aiCache.AICache = AICache;

module.exports = aiCache;

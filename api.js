/**
 * MediPulse — api.js
 * Handles all communication with the Python FastAPI backend.
 * Backend runs on http://localhost:8000
 */

const API_BASE = "http://localhost:8000";

const ApiService = {

  // ── Health check ─────────────────────────────────────
  async health() {
    try {
      const res = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(4000) });
      return res.json();
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Backend server is not responding - timeout');
      }
      throw new Error('Backend server is not running or unreachable');
    }
  },

  // ── Main analyze — queries all 5 databases ───────────
  async analyze(drug) {
    try {
      const res = await fetch(`${API_BASE}/analyze-drug`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drug }),
        signal: AbortSignal.timeout(30000)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Server error: HTTP ${res.status}`);
      }
      return res.json();
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timeout - backend server is not responding');
      }
      if (error.message.includes('Failed to fetch')) {
        throw new Error('Backend server is not running. Make sure the Python backend is started on port 8000');
      }
      throw error;
    }
  },

  // ── Analyze a specific condition ───────────────────────
  async analyzeCondition(condition) {
    try {
      const res = await fetch(`${API_BASE}/analyze-condition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ condition }),
        signal: AbortSignal.timeout(30000)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Server error: HTTP ${res.status}`);
      }
      return res.json();
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timeout - backend server is not responding');
      }
      if (error.message.includes('Failed to fetch')) {
        throw new Error('Backend server is not running. Make sure the Python backend is started on port 8000');
      }
      throw error;
    }
  },

  // ── Compare two drugs ────────────────────────────────

  async compareDrug(drug_a, drug_b) {
    try {
      const res = await fetch(`${API_BASE}/compare-drug`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drug_a, drug_b }),
        signal: AbortSignal.timeout(30000)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Server error: HTTP ${res.status}`);
      }
      return res.json();
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timeout - backend server is not responding');
      }
      if (error.message.includes('Failed to fetch')) {
        throw new Error('Backend server is not running');
      }
      throw error;
    }
  },

  async compareCondition(drug_a, drug_b) {
    try {
      const res = await fetch(`${API_BASE}/compare-condition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drug_a, drug_b }),
        signal: AbortSignal.timeout(30000)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Server error: HTTP ${res.status}`);
      }
      return res.json();
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timeout - backend server is not responding');
      }
      if (error.message.includes('Failed to fetch')) {
        throw new Error('Backend server is not running');
      }
      throw error;
    }
  },

  // ── Translate elements (Fast - Parallel requests) ─────
  // ── Translation Cache ──────────────────────────────
  _translationCache: {},

  // ── Translate elements (Optimized with Batching & Caching)
  async translate(texts, target_lang) {
    const langMap = {
      'en': 'en', 'hi': 'hi', 'es': 'es', 'fr': 'fr', 'zh': 'zh', 
      'ar': 'ar', 'pt': 'pt', 'de': 'de', 'ja': 'ja', 'ru': 'ru', 
      'ko': 'ko', 'bn': 'bn'
    };

    const targetCode = langMap[target_lang] || target_lang;
    const cacheKey = targetCode;
    if (!this._translationCache[cacheKey]) this._translationCache[cacheKey] = {};

    console.log(`[Translate] Starting OPTIMIZED translation to ${target_lang} (${texts.length} items)`);
    
    // 1. Filter out texts already in cache
    const toTranslate = [];
    const results = new Array(texts.length);
    
    for (let i = 0; i < texts.length; i++) {
      const text = texts[i];
      if (this._translationCache[cacheKey][text]) {
        results[i] = this._translationCache[cacheKey][text];
      } else {
        toTranslate.push({ text, index: i });
      }
    }

    if (toTranslate.length === 0) {
      console.log(`[Translate] All ${texts.length} items found in cache!`);
      return { translations: results };
    }

    console.log(`[Translate] Cache miss: Translating ${toTranslate.length} new items...`);

    try {
      // 2. Batch translation using a delimiter to minimize HTTP requests
      const DELIMITER = " ||| ";
      const MAX_LENGTH = 1500; // MyMemory safe limit for query param
      const translations = [];
      const batches = [];
      let currentBatch = [];
      let currentLength = 0;

      for (const item of toTranslate) {
        if (currentLength + item.text.length + DELIMITER.length > MAX_LENGTH && currentBatch.length > 0) {
          batches.push(currentBatch);
          currentBatch = [];
          currentLength = 0;
        }
        currentBatch.push(item);
        currentLength += item.text.length + DELIMITER.length;
      }
      if (currentBatch.length > 0) batches.push(currentBatch);

      console.log(`[Translate] Created ${batches.length} large batches.`);

      for (const batch of batches) {
        const combinedText = batch.map(item => item.text).join(DELIMITER);
        
        try {
          const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(combinedText)}&langpair=en|${targetCode}`);
          const data = await res.json();
          
          if (data.responseStatus === 200) {
            const translatedBatch = data.responseData.translatedText.split(DELIMITER);
            
            // Map results back to the original indices and cache them
            for (let k = 0; k < batch.length; k++) {
              const original = batch[k].text;
              const translated = translatedBatch[k] || original;
              results[batch[k].index] = translated;
              this._translationCache[cacheKey][original] = translated;
            }
          } else {
            // If API fails (e.g. rate limit), fallback to original for this batch
            batch.forEach(item => results[item.index] = item.text);
          }
        } catch (e) {
          console.error("[Translate] Batch error:", e);
          batch.forEach(item => results[item.index] = item.text);
        }
        
        // Anti-rate-limit delay
        await new Promise(r => setTimeout(r, 150));
      }
      
      console.log(`[Translate] ✓ COMPLETE!`);
      return { translations: results };
    } catch (e) {
      console.error("[Translate] System error:", e);
      return { translations: texts };
    }
  }
};

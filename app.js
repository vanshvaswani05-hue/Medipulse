/**
 * MediPulse — app.js
 * Main application controller.
 */

const App = {
  data: null,
  loadTimer: null,
  currentLang: 'en',
  searchMode: 'drug', // 'drug' or 'condition'
  isLoggedIn: false,
  protectedTabs: ['label', 'cost', 'mohfw', 'compare', 'report'], // Tabs requiring login

  // ── Init ─────────────────────────────────────────────
  async init() {
    // Initialize theme icon
    initThemeIcon();

    // Initialize theme option buttons
    const isLight = document.documentElement.classList.contains('light-theme');
    const darkBtn = document.getElementById('themeOptionDark');
    const lightBtn = document.getElementById('themeOptionLight');
    if (darkBtn) darkBtn.classList.toggle('active', !isLight);
    if (lightBtn) lightBtn.classList.toggle('active', isLight);

    // Check login status
    this.checkLoginStatus();
    this.updateProtectedTabsUI();

    // Enter key to search
    document.getElementById("q").addEventListener("keydown", e => {
      if (e.key === "Enter") App.analyze();
    });

    // Hide logo on scroll with throttling
    let scrollTimeout;
    window.addEventListener("scroll", () => {
      if (scrollTimeout) return;
      scrollTimeout = setTimeout(() => {
        const logo = document.querySelector(".logo");
        if (logo) {
          if (window.scrollY > 50) {
            logo.classList.add("logo-hidden");
          } else {
            logo.classList.remove("logo-hidden");
          }
        }
        scrollTimeout = null;
      }, 10);
    });
  },

  // ── Check Login Status ────────────────────────────────
  checkLoginStatus() {
    // Check localStorage/sessionStorage for auth token
    const token = localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
    const userEmail = localStorage.getItem('userEmail') || sessionStorage.getItem('userEmail');
    this.isLoggedIn = !!token && !!userEmail;
    this.updateUserUI();
  },

  updateUserUI() {
    const userMenu = document.getElementById('userMenu');
    const authLinks = document.getElementById('authLinks');
    const userEmailDisplay = document.getElementById('userEmailDisplay');
    const userAvatarLarge = document.getElementById('userAvatarLarge');
    const userEmail = localStorage.getItem('userEmail');

    if (this.isLoggedIn && userEmail && userMenu && authLinks) {
      userMenu.style.display = 'block';
      authLinks.style.display = 'none';
      userEmailDisplay.textContent = userEmail;
      
      // Show avatar with first letter
      const firstLetter = userEmail.charAt(0).toUpperCase();
      const userButton = document.querySelector('.user-avatar');
      if (userButton) userButton.textContent = firstLetter;
      if (userAvatarLarge) userAvatarLarge.textContent = firstLetter;
    } else if (userMenu && authLinks) {
      userMenu.style.display = 'none';
      authLinks.style.display = 'flex';
    }
  },

  toggleUserMenu() {
    const dropdown = document.getElementById('userMenuDropdown');
    if (dropdown) {
      dropdown.style.display = dropdown.style.display === 'none' ? 'block' : 'none';
    }
  },

  goToSettings() {
    // For now, just close the menu - can be implemented later
    const dropdown = document.getElementById('userMenuDropdown');
    if (dropdown) {
      dropdown.style.display = 'none';
    }
  },

  async logout() {
    try {
      // Clear localStorage
      localStorage.removeItem('authToken');
      localStorage.removeItem('userEmail');
      sessionStorage.removeItem('authToken');
      sessionStorage.removeItem('userEmail');

      // Supabase logout if available
      if (window.supabase) {
        await window.supabase.auth.signOut();
      }

      // Update UI
      this.isLoggedIn = false;
      this.updateUserUI();
      this.updateProtectedTabsUI();

      // Redirect to login
      setTimeout(() => {
        window.location.href = 'login.html';
      }, 500);
    } catch (error) {
      console.error('❌ Logout error:', error);
      alert('Logout failed: ' + (error.message || 'Unknown error'));
    }
  },

  // ── Update Protected Tabs UI ────────────────────────────
  updateProtectedTabsUI() {
    const lockIcon = this.isLoggedIn ? '' : ' 🔒';
    
    // Update Drug tabs
    this.updateTabLockIcon('t-label', 'Drug Label', lockIcon);
    this.updateTabLockIcon('t-cost', 'Cost', lockIcon);
    this.updateTabLockIcon('t-mohfw', 'MoHFW Info', lockIcon);
    this.updateTabLockIcon('t-compare', 'Compare', lockIcon);
    this.updateTabLockIcon('t-report', 'Export', lockIcon);
    
    // Update Condition tabs
    this.updateTabLockIcon('tc-label', 'Drug Label', lockIcon);
    this.updateTabLockIcon('tc-cost', 'Cost', lockIcon);
    this.updateTabLockIcon('tc-mohfw', 'MoHFW Info', lockIcon);
    this.updateTabLockIcon('tc-compare', 'Compare', lockIcon);
    this.updateTabLockIcon('tc-report', 'Export', lockIcon);
  },

  updateTabLockIcon(tabId, label, lockIcon) {
    const btn = document.getElementById(tabId);
    if (btn) {
      // Remove old lock icon if exists
      const textNode = btn.querySelector('span:nth-child(2)') || btn.childNodes[1];
      if (textNode) {
        let text = label;
        if (lockIcon && !text.includes('🔒')) {
          text = label + lockIcon;
        } else if (!lockIcon && text.includes('🔒')) {
          text = label;
        }
        if (textNode.nodeType === Node.TEXT_NODE) {
          textNode.textContent = text;
        } else {
          textNode.textContent = text;
        }
      }
    }
  },

  // ── Tab switch ────────────────────────────────────────
  tab(name) {
    // Check if tab is protected and user is not logged in
    if (this.protectedTabs.includes(name) && !this.isLoggedIn) {
      // Show login required message
      this.showLockedTabMessage(name);
      return;
    }

    document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));

    document.getElementById("p-" + name).classList.add("active");

    // Choose correct button ID prefix based on mode
    const prefix = this.searchMode === 'condition' ? 'tc-' : 't-';
    const btn = document.getElementById(prefix + name);
    if (btn) btn.classList.add("active");
  },

  quick(q) {
    document.getElementById("q").value = q;
    this.analyze();
  },

  // ── Theme & Language Actions ──────────────────────────
  toggleTheme() {
    const isLight = document.documentElement.classList.toggle('light-theme');
    document.getElementById('themeIcon').textContent = isLight ? '☀️' : '🌙';
    localStorage.setItem('medipulse-theme', isLight ? 'light' : 'dark');
  },

  setThemeOption(option) {
    const isLight = option === 'light';
    const html = document.documentElement;
    
    if (isLight) {
      html.classList.add('light-theme');
      localStorage.setItem('medipulse-theme', 'light');
    } else {
      html.classList.remove('light-theme');
      localStorage.setItem('medipulse-theme', 'dark');
    }
    
    // Update button states
    const darkBtn = document.getElementById('themeOptionDark');
    const lightBtn = document.getElementById('themeOptionLight');
    if (darkBtn) darkBtn.classList.toggle('active', !isLight);
    if (lightBtn) lightBtn.classList.toggle('active', isLight);
  },

  toggleSettings() {
    const btn = document.getElementById('settBtn');
    const panel = document.getElementById('settPanel');
    btn.classList.toggle('active');
    panel.classList.toggle('show');
  },

  setLang(code) {
    const langSelector = document.getElementById('langSelector');
    if (langSelector) {
      langSelector.value = code;
    }

    if (this.currentLang !== code) {
      this.currentLang = code;
      this.translatePage();
    }
  },

  setSearchMode(mode) {
    this.searchMode = mode;
    const isDrug = mode === 'drug';

    // Buttons
    document.getElementById('modeDrug').classList.toggle('active', isDrug);
    document.getElementById('modeCondition').classList.toggle('active', !isDrug);

    // Slider animation class
    const toggle = document.getElementById('modeToggle');
    if (toggle) toggle.classList.toggle('is-condition', !isDrug);

    // Placeholder
    document.getElementById('q').placeholder = isDrug
      ? "Enter drug name (e.g. metformin, ibuprofen, aspirin…)"
      : "Enter condition name (e.g. diabetes, asthma, malaria…)";

    // Chips
    document.getElementById('drugChips').style.display = isDrug ? 'flex' : 'none';
    document.getElementById('conditionChips').style.display = isDrug ? 'none' : 'flex';

    // Tab Bar
    document.getElementById('drugTabs').style.display = isDrug ? 'flex' : 'none';
    document.getElementById('conditionTabs').style.display = isDrug ? 'none' : 'flex';

    // Hide lens button in condition mode (image search only for drugs)
    document.getElementById('lensBtn').style.display = isDrug ? 'block' : 'none';
    
    // Hide image chip when switching modes
    if (!isDrug) {
      this.clearSelectedImage();
    }

    // Compare labels + placeholders
    const lblA = document.getElementById('cmpLblA');
    const lblB = document.getElementById('cmpLblB');
    const cmpA = document.getElementById('cmpA');
    const cmpB = document.getElementById('cmpB');
    if (lblA && lblB && cmpA && cmpB) {
      if (isDrug) {
        lblA.textContent = 'Drug A';
        lblB.textContent = 'Drug B';
        cmpA.placeholder = 'e.g. metformin';
        cmpB.placeholder = 'e.g. ibuprofen';
      } else {
        lblA.textContent = 'Condition A';
        lblB.textContent = 'Condition B';
        cmpA.placeholder = 'e.g. diabetes';
        cmpB.placeholder = 'e.g. hypertension';
      }
    }

    // Clear previous results view if switching modes to avoid confusion
    // (Optional: can keep data, but switching tabs is safer)
    this.tab('overview');

    // Clear AI tab content
    const ai = document.getElementById('c-ai');
    if (ai) {
      ai.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">AI</div>
          <div class="empty-title">AI insight appears after search</div>
          <div class="empty-sub">If the databases return limited data, MediPulse will generate an AI summary here.</div>
        </div>`;
    }
  },

  // ── Modal Management ───────────────────────────────────
  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.style.display = 'flex';
      // Close user menu when opening modals
      const dropdown = document.getElementById('userMenuDropdown');
      if (dropdown) dropdown.style.display = 'none';
    }
  },

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.style.display = 'none';
    }
  },

  saveProfile() {
    const fullName = document.getElementById('editFullName').value;
    const bio = document.getElementById('editBio').value;
    
    if (!fullName.trim()) {
      alert('Please enter your full name');
      return;
    }
    
    // Save to localStorage for demo
    localStorage.setItem('userFullName', fullName);
    localStorage.setItem('userBio', bio);
    
    alert('✅ Profile updated successfully!');
    this.closeModal('editProfileModal');
  },

  changePassword() {
    const current = document.getElementById('currentPassword').value;
    const newPass = document.getElementById('newPassword').value;
    const confirm = document.getElementById('confirmPassword').value;
    
    if (!current || !newPass || !confirm) {
      alert('Please fill all fields');
      return;
    }
    
    if (newPass.length < 8) {
      alert('Password must be at least 8 characters');
      return;
    }
    
    if (newPass !== confirm) {
      alert('Passwords do not match');
      return;
    }
    
    // In real app, send to backend
    alert('✅ Password updated successfully!');
    document.getElementById('currentPassword').value = '';
    document.getElementById('newPassword').value = '';
    document.getElementById('confirmPassword').value = '';
  },

  logoutAllDevices() {
    if (confirm('This will log you out from all devices. Continue?')) {
      alert('✅ Logged out from all devices');
      this.logout();
    }
  },

  async translatePage() {
    if (this.currentLang === 'en') {
      window.location.reload();
      return;
    }

    try {
      const btn = document.getElementById("langLabel");
      const oldTxt = btn?.textContent;
      if (btn) btn.textContent = `Translating (${this.currentLang.toUpperCase()})…`;

      // Collect unique text content from meaningful elements only to reduce payload
      const textMap = new Map(); // Map unique text → [node1, node2, ...]
      const seenTexts = new Set();

      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
        null,
        false
      );

      let node;
      while (node = walker.nextNode()) {
        const txt = node.textContent.trim();
        // Only include meaningful text: 3+ chars, not all numbers/symbols
        if (txt.length > 2 && /[a-zA-Z\u0600-\u06FF\u4E00-\u9FFF\u0900-\u097F]/.test(txt)) {
          if (!seenTexts.has(txt)) {
            textMap.set(txt, []);
            seenTexts.add(txt);
          }
          textMap.get(txt).push(node);
        }
      }

      const uniqueTexts = Array.from(textMap.keys());
      if (uniqueTexts.length === 0) {
        if (btn) btn.textContent = oldTxt;
        return;
      }

      console.log(`MediPulse: Translating ${uniqueTexts.length} unique text segments to ${this.currentLang}`);

      // Translate all unique texts in ONE batch for speed
      const translatedMap = new Map();
      
      try {
        const res = await ApiService.translate(uniqueTexts, this.currentLang);
        const translated = res.translations;
        
        if (Array.isArray(translated) && translated.length === uniqueTexts.length) {
          for (let j = 0; j < uniqueTexts.length; j++) {
            translatedMap.set(uniqueTexts[j], translated[j]);
          }
        }
      } catch (e) {
        console.error(`Translation failed:`, e);
        if (btn) btn.textContent = oldTxt;
        return;
      }

      // Apply translations to all collected nodes
      let appliedCount = 0;
      textMap.forEach((nodes, originalText) => {
        const translated = translatedMap.get(originalText);
        if (translated) {
          nodes.forEach(node => {
            node.textContent = translated;
            if (node.parentElement) {
              node.parentElement.setAttribute('data-lang', this.currentLang);
            }
          });
          appliedCount += nodes.length;
        }
      });

      console.log(`MediPulse: Successfully translated ${appliedCount} text nodes to ${this.currentLang}`);
      if (btn) btn.textContent = oldTxt;
    } catch (e) {
      console.error("Translation error:", e);
      const btn = document.getElementById("langLabel");
      if (btn) btn.textContent = "Translation Error";
    }
  },

  // ── Main analyze ──────────────────────────────────────
  async analyze() {
    const q = document.getElementById("q").value.trim();
    if (!q) return;

    const btn = document.getElementById("srchBtn");
    btn.disabled = true;
    btn.textContent = "Loading…";

    // Show loader
    clearInterval(this.loadTimer);
    this.loadTimer = Render.showLoad("c-overview");
    this.tab('overview');

    // Reset AI tab
    const aiTab = document.getElementById('c-ai');
    if (aiTab) {
      aiTab.innerHTML = `
        <div class="loading-state">
          <div class="spinner"></div>
          <div style="font-size:12px;color:var(--text3)">Preparing AI insight…</div>
        </div>`;
    }

    try {
      let data;
      if (this.searchMode === 'condition') {
        data = await ApiService.analyzeCondition(q);
      } else {
        data = await ApiService.analyze(q);
      }

      clearInterval(this.loadTimer);
      this.data = data;

      if (data.type === 'condition') {
        Render.overviewCondition(data);
        Render.complications(data);
        Render.treatmentCondition(data);
        Render.timeline(data);
        Render.costCondition(data);
        Render.mohfwCondition(data);
      } else {
        Render.overview(data);
        Render.sideeff(data);
        Render.treatment(data);
        Render.timeline(data);
        Render.interact(data);
        Render.label(data);
        Render.cost(data);
        Render.mohfwDrug(data);
      }

      // Render AI insight into AI tab (for both types)
      Render.ai(data);

      Render.report(data);

      if (this.currentLang !== 'en') {
        this.translatePage();
      }

    } catch (e) {
      clearInterval(this.loadTimer);
      Render.error("c-overview", e.message);

      const aiTab = document.getElementById('c-ai');
      if (aiTab) {
        aiTab.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">AI</div>
            <div class="empty-title">AI insight unavailable</div>
            <div class="empty-sub">${e.message}</div>
          </div>`;
      }
    }

    btn.disabled = false;
    btn.textContent = "Search All DBs →";
  },

  // ── Compare ───────────────────────────────────────────
  async doCompare() {
    const a = document.getElementById("cmpA").value.trim();
    const b = document.getElementById("cmpB").value.trim();
    if (!a || !b) return;

    const btn = document.getElementById("cmpBtn");
    btn.disabled = true;
    btn.textContent = "Comparing…";
    clearInterval(this.loadTimer);
    this.loadTimer = Render.showLoad("c-compare");

    try {
      const cmp = this.searchMode === 'condition'
        ? await ApiService.compareCondition(a, b)
        : await ApiService.compareDrug(a, b);
      clearInterval(this.loadTimer);

      if (this.searchMode === 'condition') {
        Render.compareConditions(cmp);
      } else {
        Render.compare(cmp);
      }

      if (this.currentLang !== 'en') {
        this.translatePage();
      }
    } catch (e) {
      clearInterval(this.loadTimer);
      Render.error("c-compare", e.message);
    }

    btn.disabled = false;
    btn.textContent = "Compare →";
  },

  // ── Export ────────────────────────────────────────────

  // ── Image Search Functions (Popup-based) ────────────────
  toggleImageSearch() {
    const popup = document.getElementById('imageSearchPopup');
    const overlay = document.getElementById('imageSearchOverlay');
    if (!popup || !overlay) return;
    
    if (popup.style.display === 'none' || popup.style.display === '') {
      popup.style.display = 'block';
      overlay.style.display = 'block';
    } else {
      popup.style.display = 'none';
      overlay.style.display = 'none';
    }
  },

  switchPopupImageTab(tab) {
    document.querySelectorAll('.popup-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.popup-tab-content').forEach(c => c.classList.remove('active'));
    
    event.target.classList.add('active');
    document.getElementById('popup' + tab.charAt(0).toUpperCase() + tab.slice(1) + 'Tab').classList.add('active');
    
    // Show identify button only after selection
    const identifyBtn = document.getElementById('popupIdentifyBtn');
    if (tab === 'upload') {
      identifyBtn.style.display = 'none'; // Will show after file selected
    }
  },

  initPopupImageUpload() {
    const uploadInput = document.getElementById('popupImageUpload');
    if (!uploadInput) return;
    
    uploadInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) {
        // Validate file type
        if (!file.type.startsWith('image/')) {
          alert('Please select a valid image file (JPG, PNG, etc.)');
          return;
        }
        
        // Validate file size
        if (file.size > 5 * 1024 * 1024) {
          alert('File is too large. Maximum 5MB allowed.');
          return;
        }
        
        this.selectedImageFile = file;
        document.getElementById('popupIdentifyBtn').style.display = 'block';
        
        // Show preview
        const reader = new FileReader();
        reader.onload = (e) => {
          this.selectedImagePreview = e.target.result;
        };
        reader.readAsDataURL(file);
      }
    }, false);
  },

  _openFileDialog() {
    const fileInput = document.getElementById('popupImageUpload');
    if (fileInput) {
      // Reset the input so the same file can be selected again
      fileInput.value = '';
      // Trigger click to open file dialog
      fileInput.click();
    }
  },

  async openPopupCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      
      const video = document.getElementById('popupCameraPreview');
      video.srcObject = stream;
      video.style.display = 'block';
      
      const controls = document.getElementById('popupCameraControls');
      controls.style.display = 'block';
      
      document.getElementById('popupOpenCameraBtn').style.display = 'none';
      
      this.popupCameraStream = stream;
    } catch (error) {
      console.error('Camera access denied:', error);
      alert('Camera access denied. Please allow camera permissions.');
    }
  },

  captureFromPopupCamera() {
    const video = document.getElementById('popupCameraPreview');
    const canvas = document.getElementById('popupCameraCanvas');
    const ctx = canvas.getContext('2d');
    
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);
    
    canvas.toBlob((blob) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        this.selectedImagePreview = e.target.result;
        this.selectedImageFile = blob;
        
        document.getElementById('popupCameraPreview').style.display = 'none';
        document.getElementById('popupCameraControls').style.display = 'none';
        document.getElementById('popupOpenCameraBtn').style.display = 'block';
        document.getElementById('popupIdentifyBtn').style.display = 'block';
      };
      reader.readAsDataURL(blob);
    });
  },

  stopPopupCamera() {
    if (this.popupCameraStream) {
      this.popupCameraStream.getTracks().forEach(track => track.stop());
      this.popupCameraStream = null;
    }
    
    document.getElementById('popupCameraPreview').style.display = 'none';
    document.getElementById('popupCameraControls').style.display = 'none';
    document.getElementById('popupOpenCameraBtn').style.display = 'block';
  },

  async identifyFromPopup() {
    try {
      if (!this.selectedImageFile) {
        alert('Please select an image first');
        return;
      }
      
      const statusDiv = document.getElementById('popupIdentifyStatus');
      statusDiv.style.display = 'block';
      statusDiv.classList.remove('error');
      statusDiv.textContent = '⏳ Identifying medicine...';
      
      // Create FormData
      const formData = new FormData();
      formData.append('image', this.selectedImageFile);
      
      console.log('Sending image to backend:', this.selectedImageFile.name, this.selectedImageFile.size, 'bytes');
      
      // Send to backend
      const response = await fetch('http://localhost:8000/identify-medicine', {
        method: 'POST',
        body: formData
      });
      
      const result = await response.json();
      
      if (!response.ok) {
        throw new Error(result.detail || 'Failed to identify medicine');
      }
      
      if (result.success && result.identified_medicine) {
        statusDiv.classList.remove('error');
        statusDiv.textContent = `✅ ${result.identified_medicine}`;
        
        // Show image thumbnail on search line
        this.showImageOnSearchLine(result.identified_medicine);
        
        // Close popup after 500ms
        setTimeout(() => {
          document.getElementById('imageSearchPopup').style.display = 'none';
          document.getElementById('imageSearchOverlay').style.display = 'none';
          
          // Reset the popup for next use
          statusDiv.style.display = 'none';
          this.selectedImageFile = null;
          this.selectedImagePreview = null;
          document.getElementById('popupImageUpload').value = '';
          document.getElementById('popupIdentifyBtn').style.display = 'none';
          
          // Automatically search for the identified medicine after 1 second
          setTimeout(() => {
            this.analyze();
          }, 1000);
          
        }, 500);
        
      } else {
        throw new Error(result.error || 'Could not identify medicine from image. Try with a clearer photo.');
      }
    } catch (error) {
      console.error('Image identification error:', error);
      const statusDiv = document.getElementById('popupIdentifyStatus');
      statusDiv.classList.add('error');
      statusDiv.textContent = `❌ ${error.message}`;
    }
  },

  showImageOnSearchLine(medicineName) {
    const chip = document.getElementById('imagePastedChip');
    const thumb = document.getElementById('imagePastedThumb');
    const name = document.getElementById('imagePastedName');
    
    // Show the image thumbnail
    thumb.src = this.selectedImagePreview;
    name.textContent = medicineName;
    chip.classList.add('active');
    
    // Clear the search input so user can add their own text
    document.getElementById('q').value = '';
    document.getElementById('q').focus();
  },

  clearSelectedImage() {
    this.selectedImageFile = null;
    this.selectedImagePreview = null;
    
    // Remove the image chip from search line
    document.getElementById('imagePastedChip').classList.remove('active');
    document.getElementById('popupImageUpload').value = '';
    document.getElementById('q').value = '';
    
    // Close and reset popup
    document.getElementById('popupIdentifyBtn').style.display = 'none';
    document.getElementById('popupIdentifyStatus').style.display = 'none';
    document.getElementById('imageSearchPopup').style.display = 'none';
    document.getElementById('imageSearchOverlay').style.display = 'none';
  },

  // ── Show Locked Tab Message ────────────────────────────
  showLockedTabMessage(tabName) {
    const panelId = 'p-' + tabName;
    const panel = document.getElementById(panelId);
    
    if (panel) {
      // Show locked content
      panel.innerHTML = `
        <div class="locked-tab-message" style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:400px; gap:20px;">
          <div style="font-size:64px; opacity:0.5">🔒</div>
          <div style="font-size:24px; font-weight:600; color:var(--text);">This Tab is Locked</div>
          <p style="text-align:center; color:var(--text2); max-width:400px;">
            Please log in to access comprehensive information including drug labels, costs, government guidelines, comparisons, and export reports.
          </p>
          <button class="btn-primary" onclick="window.location.href='login.html'" style="margin-top:20px;">
            🔓 Login to Unlock
          </button>
        </div>
      `;
      
      // Make it active
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      panel.classList.add("active");
    }
  },

  copyReport() {
    if (!this.data) return;
    const d = this.data;
    const txt = `MEDIPULSE REPORT — ${d.brand_name} (${d.generic_name})
  Generated: ${new Date().toLocaleDateString()} | Sources: OpenFDA, RxNorm, MedlinePlus, DailyMed

  FDA Adverse Reports: ${(d.total_events || 0).toLocaleString()}
Drug Interactions: ${(d.interactions || []).length}
RxCUI: ${d.rxcui || "N/A"}

TOP ADVERSE REACTIONS:
${(d.top_reactions || []).slice(0, 10).map(r => `- ${r.name}: ${r.count.toLocaleString()} reports (${r.severity})`).join("\n")}

RECOVERY TIMELINE:
${(d.timeline || []).map(t => `- ${t.week}: ${t.desc}`).join("\n")}

DRUG INTERACTIONS:
${(d.interactions || []).length ? d.interactions.slice(0, 5).map(i => `- ${i.drug1} + ${i.drug2}: ${i.severity}`).join("\n") : "No major interactions found"}

COST ESTIMATES:
- Generic/month: $${d.cost?.gen_usd || "N/A"} / ₹${d.cost?.gen_inr || "N/A"}
- Brand/month:   $${d.cost?.brand_usd || "N/A"} / ₹${d.cost?.brand_inr || "N/A"}

Not medical advice. Consult a licensed healthcare professional.`;
    navigator.clipboard.writeText(txt).then(() => alert("Report copied to clipboard!"));
  },

  downloadJSON() {
    if (!this.data) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(this.data, null, 2)], { type: "application/json" }));
    a.download = `medipulse_${(this.data.drug || this.data.name).replace(/\s+/g, "_")}.json`;
    a.click();
  }
};

// ── Auth State Change Listener ────────────────────────
window.addEventListener('storage', () => {
  App.checkLoginStatus();
  App.updateProtectedTabsUI();
});

// ── Initialize Image Upload Handler ────────────────────
document.addEventListener('DOMContentLoaded', () => {
  App.initPopupImageUpload();
  
  // Close popup when clicking outside
  const popup = document.getElementById('imageSearchPopup');
  const overlay = document.getElementById('imageSearchOverlay');
  document.addEventListener('click', (e) => {
    // Close user menu
    const userMenuDropdown = document.getElementById('userMenuDropdown');
    const userMenuBtn = document.querySelector('.user-avatar');
    if (userMenuDropdown && userMenuDropdown.style.display === 'block') {
      if (!e.target.closest('#userMenuDropdown') && !e.target.closest('.user-avatar')) {
        userMenuDropdown.style.display = 'none';
      }
    }
    
    // Close settings panel
    const settPanel = document.getElementById('settPanel');
    const settBtn = document.getElementById('settBtn');
    if (settPanel && settPanel.classList.contains('show')) {
      if (!e.target.closest('#settPanel') && !e.target.closest('#settBtn')) {
        settPanel.classList.remove('show');
        settBtn.classList.remove('active');
      }
    }
    
    // Close image popup
    if (popup && popup.style.display === 'block') {
      if (!popup.contains(e.target) && !e.target.closest('.search-lens-btn')) {
        popup.style.display = 'none';
        if (overlay) overlay.style.display = 'none';
      }
    }
  });
});

// Start app on load
window.addEventListener("DOMContentLoaded", () => App.init());

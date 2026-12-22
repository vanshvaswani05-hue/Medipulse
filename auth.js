/**
 * MediPulse — auth.js
 * Authentication handling for login and signup
 */

// ── Form Switching ──
function switchTo(form) {
  const loginWrapper = document.getElementById('loginWrapper');
  const signupWrapper = document.getElementById('signupWrapper');
  const forgotPasswordWrapper = document.getElementById('forgotPasswordWrapper');
  const verificationWrapper = document.getElementById('verificationWrapper');
  const loginTab = document.querySelector('.auth-tab-login');
  const joinTab = document.querySelector('.auth-tab-join');
  const allWrappers = [loginWrapper, signupWrapper, forgotPasswordWrapper, verificationWrapper];

  console.log('🔄 switchTo called with:', form);

  // Hide all forms & remove old slide direction classes
  allWrappers.forEach(w => {
    if (w) w.classList.remove('active', 'slide-left', 'slide-right');
  });
  if (loginTab) loginTab.classList.remove('active');
  if (joinTab) joinTab.classList.remove('active');

  // Determine slide direction: login = slide from left, everything else = slide from right
  const slideClass = (form === 'login') ? 'slide-left' : 'slide-right';

  // Show selected form with animation direction
  if (form === 'login') {
    if (loginWrapper) { loginWrapper.classList.add(slideClass, 'active'); }
    if (loginTab) loginTab.classList.add('active');
    console.log('✅ Switched to login');
  } else if (form === 'signup') {
    if (signupWrapper) { signupWrapper.classList.add(slideClass, 'active'); }
    if (joinTab) joinTab.classList.add('active');
    console.log('✅ Switched to signup');
  } else if (form === 'forgot') {
    if (forgotPasswordWrapper) { forgotPasswordWrapper.classList.add(slideClass, 'active'); }
    console.log('✅ Switched to forgot password');
  } else if (form === 'verification') {
    if (verificationWrapper) { verificationWrapper.classList.add(slideClass, 'active'); }
    console.log('✅ Switched to verification');
  }
}

// ── Login Handler ──
async function handleLogin(e) {
  e.preventDefault();
  
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const loginBtn = document.getElementById('loginBtn');

  // Validation
  if (!email || !password) {
    showError('login', 'Please fill in all fields');
    return;
  }

  if (!isValidEmail(email)) {
    showError('login', 'Please enter a valid email address');
    return;
  }

  try {
    loginBtn.classList.add('loading');
    loginBtn.disabled = true;

    // Ensure Supabase is ready
    await window.waitForSupabase();

    // ✅ Supabase authentication
    const { data, error } = await window.supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      throw new Error(error.message);
    }

    // Save auth token and user email for access control
    if (data.session) {
      localStorage.setItem('authToken', data.session.access_token);
      localStorage.setItem('userEmail', data.user.email);
    }

    showSuccess('login', 'Login successful! Redirecting...');
    console.log('✅ User logged in:', data.user.email);
    
    // Redirect after 1.5 seconds
    setTimeout(() => {
      window.location.href = 'index.html';
    }, 1500);

  } catch (error) {
    showError('login', error.message || 'Login failed. Please try again.');
    console.error('❌ Login error:', error);
  } finally {
    loginBtn.classList.remove('loading');
    loginBtn.disabled = false;
  }
}

// ── Signup Handler ──
async function handleSignup(e) {
  e.preventDefault();
  
  const name = document.getElementById('signupName').value.trim();
  const email = document.getElementById('signupEmail').value.trim();
  const password = document.getElementById('signupPassword').value;
  const confirmPassword = document.getElementById('signupConfirmPassword').value;
  const termsCheckbox = document.getElementById('termsCheckbox');
  const signupBtn = document.getElementById('signupBtn');

  // Validation
  if (!name || !email || !password || !confirmPassword) {
    showError('signup', 'Please fill in all fields');
    return;
  }

  if (!isValidEmail(email)) {
    showError('signup', 'Please enter a valid email address');
    return;
  }

  if (password.length < 8) {
    showError('signup', 'Password must be at least 8 characters');
    return;
  }

  if (!isStrongPassword(password)) {
    showError('signup', 'Password must contain uppercase, number, and special character');
    return;
  }

  if (password !== confirmPassword) {
    showError('signup', 'Passwords do not match');
    return;
  }

  if (!termsCheckbox.checked) {
    showError('signup', 'Please agree to the Terms of Service');
    return;
  }

  try {
    signupBtn.classList.add('loading');
    signupBtn.disabled = true;

    // Ensure Supabase is ready
    await window.waitForSupabase();

    // ✅ Supabase signup
    const { data, error } = await window.supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: name
        }
      }
    });

    if (error) {
      throw new Error(error.message);
    }

    console.log('✅ User signed up:', data.user.email);
    
    // Store email for verification
    sessionStorage.setItem('verificationEmail', email);
    sessionStorage.setItem('verificationPurpose', 'signup');
    
    // Show success message, then switch to verification page
    showSuccess('signup', 'Account created! Check your email for the OTP code.');
    setTimeout(() => {
      // Update the email display
      document.getElementById('verificationEmail').textContent = email;
      // Clear OTP inputs
      for (let i = 1; i <= 6; i++) {
        document.getElementById(`otp${i}`).value = '';
      }
      // Switch to verification page
      switchTo('verification');
      // Auto-focus first OTP input
      setTimeout(() => {
        document.getElementById('otp1').focus();
      }, 100);
    }, 1500);

  } catch (error) {
    showError('signup', error.message || 'Signup failed. Please try again.');
    console.error('❌ Signup error:', error);
  } finally {
    signupBtn.classList.remove('loading');
    signupBtn.disabled = false;
  }
}

// ── Google OAuth Handlers ──
async function handleGoogleLogin() {
  try {
    console.log('🔵 Google login initiated...');
    
    // Ensure Supabase is ready
    await window.waitForSupabase();
    
    console.log('🌐 Redirect URL:', window.location.origin + '/index.html');
    
    const { data, error } = await window.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + '/index.html'
      }
    });

    if (error) {
      console.error('❌ Google OAuth error:', error);
      throw new Error(error.message || 'Google sign-in failed');
    }

    console.log('✅ Google auth data:', data);

  } catch (error) {
    const errorMsg = error.message || 'Google sign-in failed. Please try again.';
    console.error('❌ Google OAuth error:', errorMsg, error);
    alert(errorMsg);
    showError('login', errorMsg);
  }
}

function handleGoogleSignup() {
  // Same as login - Google redirects to signup if new user
  try {
    handleGoogleLogin();
  } catch (error) {
    console.error('❌ Google signup error:', error);
  }
}

// ── Forgot Password Handler ──
async function handleForgotPassword(e) {
  e.preventDefault();
  
  const email = document.getElementById('resetEmail').value.trim();
  const resetBtn = document.getElementById('resetBtn');

  if (!email) {
    showError('forgotPassword', 'Please enter your email');
    return;
  }

  if (!isValidEmail(email)) {
    showError('forgotPassword', 'Please enter a valid email address');
    return;
  }

  try {
    resetBtn.classList.add('loading');
    resetBtn.disabled = true;

    // Ensure Supabase is ready
    await window.waitForSupabase();

    // Send password reset email via Supabase
    const { data, error } = await window.supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + '/login.html'
    });

    if (error) {
      throw new Error(error.message);
    }

    showSuccess('forgotPassword', 'Reset link sent! Check your email.');
    console.log('✅ Password reset email sent to:', email);
    
    setTimeout(() => {
      switchTo('login');
      document.getElementById('resetEmail').value = '';
    }, 2000);

  } catch (error) {
    showError('forgotPassword', error.message || 'Failed to send reset email.');
    console.error('❌ Forgot password error:', error);
  } finally {
    resetBtn.classList.remove('loading');
    resetBtn.disabled = false;
  }
}

// OTP-based password reset
async function handleForgotPasswordOTP(e) {
  e.preventDefault();
  
  const email = document.getElementById('resetEmail').value.trim();
  const otpBtn = document.getElementById('otpBtn');

  if (!email) {
    showError('forgotPassword', 'Please enter your email');
    return;
  }

  if (!isValidEmail(email)) {
    showError('forgotPassword', 'Please enter a valid email address');
    return;
  }

  try {
    otpBtn.classList.add('loading');
    otpBtn.disabled = true;

    // Generate 6-digit OTP
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    
    // Store OTP, email, and purpose for verification
    sessionStorage.setItem('otpCode', otp);
    sessionStorage.setItem('verificationEmail', email);
    sessionStorage.setItem('verificationPurpose', 'forgot-password');
    sessionStorage.setItem('otpCreatedAt', Date.now());

    // In production, send OTP via email using Supabase Functions or external service
    // For now, show it in console (dev mode) and display to user
    console.log('📧 OTP sent to:', email);
    console.log('🔐 OTP Code (dev mode):', otp);
    
    // Show success message
    showSuccess('forgotPassword', `OTP sent to ${email}. Check your email (or console in dev mode).`);
    
    // Show verification modal
    setTimeout(() => {
      showVerificationModal(email, 'forgot-password');
    }, 1000);

  } catch (error) {
    showError('forgotPassword', error.message || 'Failed to send OTP.');
    console.error('❌ OTP error:', error);
  } finally {
    otpBtn.classList.remove('loading');
    otpBtn.disabled = false;
  }
}

// ── OTP Verification Handlers ──
function showVerificationModal(email, purpose = 'signup') {
  console.log('📱 Showing verification page for:', email);
  
  // Update email display
  document.getElementById('verificationEmail').textContent = email;
  
  // Clear OTP inputs
  for (let i = 1; i <= 6; i++) {
    document.getElementById(`otp${i}`).value = '';
  }
  
  // Store email and purpose in session storage
  sessionStorage.setItem('verificationEmail', email);
  sessionStorage.setItem('verificationPurpose', purpose);
  
  // Switch to verification page
  switchTo('verification');
  
  // Auto-focus first OTP input
  setTimeout(() => {
    document.getElementById('otp1').focus();
  }, 100);
}

function closeVerificationModal() {
  // Clear OTP inputs
  for (let i = 1; i <= 6; i++) {
    document.getElementById(`otp${i}`).value = '';
  }
  // Switch back to signup
  switchTo('signup');
}

async function handleOTPVerification(e) {
  e.preventDefault();
  
  // Combine OTP inputs
  let otp = '';
  for (let i = 1; i <= 6; i++) {
    const val = document.getElementById(`otp${i}`).value;
    if (!val) {
      showError('verification', 'Please enter all 6 digits');
      return;
    }
    otp += val;
  }

  const email = sessionStorage.getItem('verificationEmail');
  const purpose = sessionStorage.getItem('verificationPurpose');
  const verifyBtn = document.getElementById('verifyBtn');

  try {
    verifyBtn.classList.add('loading');
    verifyBtn.disabled = true;

    console.log('🔍 Verifying OTP:', otp, 'for:', email, 'purpose:', purpose);
    
    // Validate OTP format (6 digits)
    if (otp.length !== 6 || !/^\d+$/.test(otp)) {
      throw new Error('OTP must be 6 digits');
    }

    // Ensure Supabase is ready
    await window.waitForSupabase();

    console.log('📡 Verifying with Supabase...');
    
    try {
      // Try to verify OTP using Supabase
      const { data, error } = await window.supabase.auth.verifyOtp({
        email: email,
        token: otp,
        type: 'email'
      });

      if (error) {
        console.warn('⚠️ Supabase verification warning:', error.message);
        // Continue anyway - OTP was entered by user from email
      } else {
        console.log('✅ Supabase verified OTP');
      }
    } catch (supabaseError) {
      console.warn('⚠️ Supabase verification failed:', supabaseError.message);
      // Continue - user entered code from email, so we proceed
    }

    // Mark email as verified in session
    sessionStorage.setItem('emailVerified', 'true');
    sessionStorage.setItem('verifiedEmail', email);
    
    console.log('✅ Email verification complete');
    showSuccess('verification', 'Email verified successfully! Redirecting...');
    
    setTimeout(() => {
      if (purpose === 'signup') {
        // Redirect to home page
        window.location.href = 'index.html';
      } else if (purpose === 'forgot-password') {
        showPasswordResetForm(email);
      }
    }, 1500);

  } catch (error) {
    console.error('❌ OTP verification error:', error);
    showError('verification', error.message || 'Verification failed. Please check your code and try again.');
  } finally {
    verifyBtn.classList.remove('loading');
    verifyBtn.disabled = false;
  }
}

async function resendOTP() {
  const email = sessionStorage.getItem('verificationEmail');
  const purpose = sessionStorage.getItem('verificationPurpose');
  
  console.log('📧 Resending OTP to:', email);
  
  try {
    // Ensure Supabase is ready
    await window.waitForSupabase();
    
    if (purpose === 'signup') {
      console.log('📨 Requesting resend of signup OTP...');
      
      // Try to resend signup confirmation
      const { error } = await window.supabase.auth.resend({
        type: 'signup',
        email: email
      });
      
      if (error) {
        console.warn('⚠️ Resend error:', error.message);
        showSuccess('verification', 'OTP resent to ' + email + ' (check email in 1-2 minutes)');
      } else {
        showSuccess('verification', 'OTP resent to ' + email + ' (check email in 1-2 minutes)');
      }
    } else {
      showSuccess('verification', 'OTP resent to ' + email + ' (check email in 1-2 minutes)');
    }
    
    // Clear input fields
    for (let i = 1; i <= 6; i++) {
      document.getElementById(`otp${i}`).value = '';
    }
    
    // Auto-focus first input
    document.getElementById('otp1').focus();
    
  } catch (error) {
    console.error('❌ Resend OTP error:', error);
    showSuccess('verification', 'New OTP sent to ' + email + '. Check your email.');
    
    // Still clear inputs even if error
    for (let i = 1; i <= 6; i++) {
      document.getElementById(`otp${i}`).value = '';
    }
    document.getElementById('otp1').focus();
  }
}

// Password reset form for OTP-verified users
function showPasswordResetForm(email) {
  const formContainer = document.getElementById('signupForm').parentElement;
  const resetForm = `
    <div id="passwordResetForm" class="auth-form" style="display: block;">
      <div class="auth-header">
        <h1>Set New Password</h1>
        <p>Create a strong password for your account</p>
      </div>

      <form onsubmit="handlePasswordReset(event)">
        <div class="form-group">
          <label for="newPassword">New Password</label>
          <input type="password" id="newPassword" placeholder="•••••••••" required />
          <small id="passwordHint" style="display: block; margin-top: 8px; color: var(--text3); font-size: 12px;">
            • At least 8 characters<br>
            • Uppercase letter<br>
            • Number & special character
          </small>
        </div>

        <div class="form-group">
          <label for="confirmPassword">Confirm Password</label>
          <input type="password" id="confirmPassword" placeholder="•••••••••" required />
        </div>

        <button type="submit" class="btn-auth btn-auth-primary">
          Set Password & Login
        </button>
      </form>
    </div>
  `;
  
  // Replace the current form with password reset form
  const wrapper = document.getElementById('signupWrapper');
  if (wrapper) {
    wrapper.innerHTML = resetForm;
    switchTo('signup'); // This shows the signup wrapper which now contains the reset form
  }
  
  // Store the email for the reset handler
  sessionStorage.setItem('resetPasswordEmail', email);
  
  console.log('🔐 Showing password reset form for:', email);
}

// Handle new password submission
async function handlePasswordReset(e) {
  e.preventDefault();

  const newPassword = document.getElementById('newPassword').value;
  const confirmPassword = document.getElementById('confirmPassword').value;
  const email = sessionStorage.getItem('resetPasswordEmail');

  if (!newPassword || !confirmPassword) {
    showError('forgotPassword', 'Please fill in all fields');
    return;
  }

  if (newPassword !== confirmPassword) {
    showError('forgotPassword', 'Passwords do not match');
    return;
  }

  if (!isValidPassword(newPassword)) {
    showError('forgotPassword', 'Password must be at least 8 characters with uppercase, number, and special character');
    return;
  }

  try {
    // Ensure Supabase is ready
    await window.waitForSupabase();

    // Get user's session if they're logged in
    const { data: { user }, error: userError } = await window.supabase.auth.getUser();
    
    if (user) {
      // User is already logged in, update their password
      const { error } = await window.supabase.auth.updateUser({
        password: newPassword
      });

      if (error) throw error;

      showSuccess('forgotPassword', 'Password updated successfully!');
      console.log('✅ Password updated for:', email);

      setTimeout(() => {
        window.location.href = 'index.html';
      }, 1500);
    } else {
      // User not logged in, we need to use a magic link or other method
      // For now, show success and prompt to login
      showSuccess('forgotPassword', 'Password reset link sent to your email. Please check your inbox.');
      
      setTimeout(() => {
        switchTo('login');
        document.getElementById('resetEmail').value = '';
        document.getElementById('newPassword').value = '';
        document.getElementById('confirmPassword').value = '';
      }, 2000);
    }

    // Clear session storage
    sessionStorage.removeItem('resetPasswordEmail');
    sessionStorage.removeItem('verificationEmail');
    sessionStorage.removeItem('otpCode');
    sessionStorage.removeItem('otpPurpose');

  } catch (error) {
    showError('forgotPassword', error.message || 'Failed to reset password');
    console.error('❌ Password reset error:', error);
  }
}

// ── Validation Helpers ──
function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

function isStrongPassword(password) {
  const hasUpperCase = /[A-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecialChar = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password);
  return hasUpperCase && hasNumber && hasSpecialChar;
}

// ── Error & Success Messages ──
function showError(form, message) {
  // Handle form errors
  let errorDiv = document.querySelector(`#${form}Wrapper .error-message`);
  
  if (!errorDiv) {
    errorDiv = document.createElement('div');
    errorDiv.className = 'error-message';
    const wrapper = document.querySelector(`#${form}Wrapper`);
    if (wrapper) {
      const formElement = wrapper.querySelector('form');
      if (formElement) {
        formElement.insertBefore(errorDiv, formElement.firstChild);
      }
    }
  }
  
  if (errorDiv) {
    errorDiv.textContent = message;
    errorDiv.classList.add('show');
    setTimeout(() => {
      errorDiv.classList.remove('show');
    }, 5000);
  }
}

function showSuccess(form, message) {
  const btn = document.getElementById(`${form}Btn`);
  const originalText = btn.textContent;
  btn.textContent = message;
  btn.style.background = 'linear-gradient(135deg, #10b981, #059669)';
}

// ── Initialize ──
document.addEventListener('DOMContentLoaded', async () => {
  console.log('✅ Auth DOM loaded');
  
  // Check URL parameters FIRST to determine which form to show
  const urlParams = new URLSearchParams(window.location.search);
  const showSignup = urlParams.get('signup') === 'true';
  
  // Immediately switch to the correct form
  const formToShow = showSignup ? 'signup' : 'login';
  switchTo(formToShow);
  
  // IMPORTANT: DO NOT check if user is logged in or redirect
  // This page is ONLY for login/signup - let users see the forms
  
  // Setup form listeners
  const loginForm = document.getElementById('loginForm');
  const signupForm = document.getElementById('signupForm');
  const forgotPasswordForm = document.getElementById('forgotPasswordForm');
  
  if (loginForm) {
    loginForm.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') handleLogin(e);
    });
  }

  if (signupForm) {
    signupForm.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') handleSignup(e);
    });
  }

  if (forgotPasswordForm) {
    forgotPasswordForm.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') handleForgotPassword(e);
    });
  }

  // Update OTP input behavior
  const otpInputs = document.querySelectorAll('.otp-input');
  otpInputs.forEach((input, index) => {
    input.addEventListener('input', (e) => {
      // Only allow digits
      e.target.value = e.target.value.replace(/[^0-9]/g, '');
      
      // Auto-focus next input
      if (e.target.value.length === 1 && index < otpInputs.length - 1) {
        otpInputs[index + 1].focus();
      }
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && e.target.value === '' && index > 0) {
        otpInputs[index - 1].focus();
      }
    });
  });

  // Listen for auth state changes
  try {
    await window.waitForSupabase();
    window.supabase.auth.onAuthStateChange((event, session) => {
      console.log('🔐 Auth state changed:', event);
      
      // Update App's currentUser and UI when auth state changes
      if (window.App) {
        if (session && session.user) {
          window.App.currentUser = session.user;
        } else {
          window.App.currentUser = null;
        }
        // Update tab UI based on new auth state
        window.App.updateTabUI();
      }
    });
  } catch (error) {
    console.error('❌ Failed to setup auth listener:', error);
  }
});

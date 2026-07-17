/* ===== Firebase Auth Core ===== */
(function() {
  'use strict';

  // --- REPLACE WITH YOUR FIREBASE CONFIG ---
  var firebaseConfig = {
    apiKey: 'YOUR_API_KEY',
    authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
    projectId: 'YOUR_PROJECT_ID',
    storageBucket: 'YOUR_PROJECT_ID.firebasestorage.app',
    messagingSenderId: 'YOUR_SENDER_ID',
    appId: 'YOUR_APP_ID'
  };

  firebase.initializeApp(firebaseConfig);
  const auth = firebase.auth();

  // --- Update the auth area in the header ---
  function updateAuthLink(user) {
    var link = document.getElementById('auth-link');
    if (!link) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
          updateAuthLink(user);
        });
      }
      return;
    }

    if (user) {
      var name = user.displayName || user.email || 'Profile';
      var dropdown = document.createElement('span');
      dropdown.className = 'auth-dropdown';
      dropdown.innerHTML =
        '<span class="auth-dropdown-toggle" onclick="event.stopPropagation();this.parentElement.classList.toggle(\'open\')">' + name + ' ▾</span>' +
        '<div class="auth-dropdown-menu">' +
          '<a href="/dashboard.html">Dashboard</a>' +
          '<a href="#" class="auth-signout">Sign out</a>' +
        '</div>';

      link.parentNode.replaceChild(dropdown, link);

      dropdown.querySelector('.auth-signout').onclick = function(e) {
        e.preventDefault();
        auth.signOut();
      };

      document.addEventListener('click', function(e) {
        if (!dropdown.contains(e.target)) {
          dropdown.classList.remove('open');
        }
      });

    } else {
      link.textContent = link.getAttribute('data-label') || 'Sign in';
      link.href = link.getAttribute('data-href') || '/login.html';
      link.onclick = null;
    }
  }

  // --- Auth State Listener ---
  auth.onAuthStateChanged(function(user) {
    updateAuthLink(user);
  });

  // --- FirebaseUI Config (used on login.html) ---
  window.initFirebaseUI = function(containerId) {
    var ui = firebaseui.auth.AuthUI.getInstance() || new firebaseui.auth.AuthUI(auth);
    var uiConfig = {
      signInSuccessUrl: '/',
      signInOptions: [
        firebase.auth.GoogleAuthProvider.PROVIDER_ID
      ],
      signInFlow: 'popup',
      tosUrl: '/about.html',
      privacyPolicyUrl: '/about.html'
    };

    ui.start('#' + (containerId || 'firebaseui-auth-container'), uiConfig);
  };

})();

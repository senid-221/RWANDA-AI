(function () {
  'use strict';

  function show(message) {
    var root = document.getElementById('root');
    var screen = document.getElementById('startup-fallback');
    if (!root || !screen) return;
    var detail = document.getElementById('startup-diagnostic-detail');
    if (!detail) {
      detail = document.createElement('pre');
      detail.id = 'startup-diagnostic-detail';
      detail.className = 'startup-detail';
      screen.appendChild(detail);
    }
    detail.textContent = message;
  }

  window.addEventListener('error', function (event) {
    if (!event) return;
    var message = event.message || 'A frontend script failed to load.';
    if (event.filename) message += '\nFile: ' + event.filename;
    if (event.lineno) message += '\nLine: ' + event.lineno;
    show('Frontend startup error:\n' + message);
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    show('Frontend startup promise error:\n' +
      (reason && reason.stack ? reason.stack :
        reason && reason.message ? reason.message : String(reason || 'Unknown error')));
  });

  window.addEventListener('DOMContentLoaded', function () {
    var modules = document.querySelectorAll('script[type="module"]');
    modules.forEach(function (script) {
      script.addEventListener('error', function () {
        show('Browser yananiwe gufungura JavaScript module: ' + (script.src || '(module URL missing)'));
      });
    });
  });

  window.setTimeout(function () {
    if (document.getElementById('startup-fallback')) {
      var scripts = Array.prototype.map.call(
        document.querySelectorAll('script[src]'),
        function (script) { return script.src; }
      );
      show('React ntiyatangije interface mu masegonda 12.\nJavaScript files: ' +
        (scripts.join('\n') || 'Nta JavaScript file yabonetse.'));
    }
  }, 12000);
})();

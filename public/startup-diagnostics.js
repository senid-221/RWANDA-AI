(function () {
  'use strict';

  function show(message) {
    var screen = document.getElementById('startup-fallback');
    if (!screen) return;
    var detail = document.getElementById('startup-diagnostic-detail');
    if (!detail) {
      detail = document.createElement('pre');
      detail.id = 'startup-diagnostic-detail';
      detail.className = 'startup-detail';
      screen.appendChild(detail);
    }
    detail.textContent = message;
  }

  // Capture resource errors before deferred/module scripts execute.
  window.addEventListener('error', function (event) {
    if (!event) return;
    var target = event.target;
    if (target && target !== window && target.src) {
      show('JavaScript/CSS resource failed to load:\n' + target.src);
      return;
    }
    var message = event.message || 'A frontend script failed.';
    if (event.filename) message += '\nFile: ' + event.filename;
    if (event.lineno) message += '\nLine: ' + event.lineno;
    show('Frontend JavaScript error:\n' + message);
  }, true);

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    show('Frontend startup promise error:\n' +
      (reason && reason.stack ? reason.stack :
        reason && reason.message ? reason.message : String(reason || 'Unknown error')));
  });

  document.addEventListener('securitypolicyviolation', function (event) {
    show('Browser CSP yahagaritse resource.\nDirective: ' + event.violatedDirective +
      '\nBlocked: ' + (event.blockedURI || 'unknown') +
      '\nPolicy: ' + (event.originalPolicy || 'not provided'));
  });

  window.setTimeout(function () {
    if (document.getElementById('startup-fallback')) {
      var scripts = Array.prototype.map.call(
        document.querySelectorAll('script[src]'),
        function (script) { return script.src + ' [' + (script.type || 'classic') + ']'; }
      );
      show('React ntiyatangije interface mu masegonda 12.\nScripts ziri muri page:\n' +
        (scripts.join('\n') || 'Nta JavaScript file yabonetse.') +
        '\nNiba nta CSP/resource error ibonetse, reba Render response headers na module loading.');
    }
  }, 12000);
})();

(function () {
  'use strict';
  var lastError = '';
  function show(message) {
    lastError = message;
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
  function inspectResource(url, label) {
    fetch(url, { cache: 'no-store' }).then(function (response) {
      return response.text().then(function (body) {
        var preview = body.slice(0, 240).replace(/\s+/g, ' ');
        show(label + '\nHTTP: ' + response.status + ' ' + response.statusText +
          '\nContent-Type: ' + (response.headers.get('content-type') || 'unknown') +
          '\nFinal URL: ' + response.url +
          '\nBody begins: ' + preview);
      });
    }).catch(function (error) {
      show(label + '\nFetch failed: ' + (error && error.message ? error.message : String(error)));
    });
  }
  window.addEventListener('error', function (event) {
    if (!event) return;
    var target = event.target;
    if (target && target !== window && target.src) {
      inspectResource(target.src, 'Browser yananiwe gufungura resource:\n' + target.src);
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
      var module = document.querySelector('script[type="module"][src]');
      if (module && module.src) inspectResource(module.src, 'React ntiyatangije interface mu masegonda 12. Module response:');
      else show('React ntiyatangije interface. Nta module script yabonetse muri HTML.');
    }
  }, 12000);
})();

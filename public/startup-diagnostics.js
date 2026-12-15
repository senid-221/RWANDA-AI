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
  window.addEventListener('error', function (event) {
    if (!event) return;
    var target = event.target;
    if (target && target !== window && target.src) {
      show('JavaScript/CSS resource failed to load:\n' + target.src + '\nTurimo kugenzura HTTP status...');
      fetch(target.src, { cache: 'no-store' }).then(function (response) {
        show('Resource HTTP status: ' + response.status + ' ' + response.statusText +
          '\nContent-Type: ' + (response.headers.get('content-type') || 'unknown') +
          '\nURL: ' + target.src +
          '\nNiba status ari 404, bundle ntabwo iri muri dist/assets. Niba ari 5xx, server/deployment ni yo ifite ikibazo.');
      }).catch(function (error) {
        show('Browser yananiwe no kugera kuri JavaScript resource.\nURL: ' + target.src +
          '\nFetch error: ' + (error && error.message ? error.message : String(error)));
      });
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
      '\nBlocked: ' + (event.blockedURI || 'unknown'));
  });
  window.setTimeout(function () {
    if (document.getElementById('startup-fallback')) {
      var module = document.querySelector('script[type="module"][src]');
      if (module && module.src) {
        fetch(module.src, { cache: 'no-store' }).then(function (response) {
          show('React ntiyatangije interface.\nModule HTTP status: ' + response.status +
            '\nContent-Type: ' + (response.headers.get('content-type') || 'unknown') +
            '\nURL: ' + module.src);
        }).catch(function (error) {
          show('React ntiyatangije interface.\nModule fetch failed: ' +
            (error && error.message ? error.message : String(error)) +
            '\nURL: ' + module.src);
        });
      } else {
        show('React ntiyatangije interface. Nta module script yabonetse muri HTML.');
      }
    }
  }, 12000);
})();

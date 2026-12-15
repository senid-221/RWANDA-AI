(function () {
  'use strict';
  var diagnosed = false;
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
  function inspectModule(url) {
    if (diagnosed) return;
    diagnosed = true;
    show('Turimo gusuzuma impamvu JavaScript module yanze gukora...');
    import(url).then(function () {
      show('JavaScript module yashoboye gukora, ariko React ntiyakuyeho loading screen. Reba root element na React startup.');
    }).catch(function (error) {
      show('JavaScript MODULE EXECUTION ERROR:\n' +
        (error && error.name ? error.name + ': ' : '') +
        (error && error.message ? error.message : String(error)) +
        (error && error.stack ? '\n\n' + error.stack : '') +
        '\n\nModule URL: ' + url);
    });
  }
  window.addEventListener('error', function (event) {
    if (!event) return;
    var target = event.target;
    if (target && target !== window && target.src && /\.js(?:\?|$)/.test(target.src)) {
      inspectModule(target.src);
      return;
    }
    var message = event.message || 'A frontend script failed.';
    if (event.filename) message += '\nFile: ' + event.filename;
    if (event.lineno) message += '\nLine: ' + event.lineno;
    if (event.error && event.error.stack) message += '\n' + event.error.stack;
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
      if (module && module.src) inspectModule(module.src);
      else show('React ntiyatangije interface. Nta module script yabonetse muri HTML.');
    }
  }, 12000);
})();

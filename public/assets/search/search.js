/*
 * Site search glue, shared by the jbang.dev pages and the documentation
 * (jbang-antora-ui loads this same file).
 *
 * Search itself is Pagefind's Component UI. This file points it at the site
 * root and reports searches to Google Analytics (GA4).
 */
(function () {
  // This file is served from <site root>/assets/search/search.js
  var siteRoot = new URL('../../', document.currentScript.src).pathname

  // Result URLs are relative to the site root, wherever the site is mounted.
  var config = document.createElement('pagefind-config')
  config.setAttribute('base-url', siteRoot)
  document.body.appendChild(config)

  function track (name, params) {
    if (typeof window.gtag === 'function') window.gtag('event', name, params)
  }

  var term = ''
  var results = 0
  var reported = ''
  var timer

  // One "search" event per query the visitor settles on, not one per keystroke.
  function report () {
    clearTimeout(timer)
    if (!term || term === reported) return
    reported = term
    track('search', { search_term: term, results_count: results })
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!window.PagefindComponents) return
    // The docs mix long guides with many short man pages; don't favour the short ones.
    window.PagefindComponents.configureInstance('default', { ranking: { pageLength: 0.1 } })
    var instance = window.PagefindComponents.getInstanceManager().getInstance('default')
    instance.on('search', function (searchTerm) {
      term = (searchTerm || '').trim()
      clearTimeout(timer)
    })
    instance.on('results', function (searchResult) {
      results = searchResult && searchResult.results ? searchResult.results.length : 0
      clearTimeout(timer)
      timer = setTimeout(report, 1500)
    })
  })

  // A chosen result: report the pending search first, then the click.
  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('pagefind-modal a[href]')
    if (!link) return
    report()
    track('select_content', { content_type: 'search_result', content_id: link.getAttribute('href'), search_term: term })
  }, true)

  window.addEventListener('pagehide', report)
})()

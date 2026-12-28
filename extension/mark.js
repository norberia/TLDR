const msg = chrome.i18n.getMessage

// An inline mark keeps even truncated titles identifiable. It contains no
// text, so selecting the headline still copies only the actual headline.
function markTitle(node) {
  const mark = document.createElement('span')
  mark.setAttribute('data-tldr-mark', '')
  mark.setAttribute('role', 'img')
  mark.setAttribute('aria-label', msg('rewritten'))
  // Same path as icon.svg. The shadow root isolates the mark from news-site SVG styles.
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 32 32')
  svg.style.display = 'block'
  const outline =
    'M6 3h20a5 5 0 0 1 5 5v12a5 5 0 0 1-5 5H15l-8 6v-6H6a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5z'
  const bubble = document.createElementNS(ns, 'path')
  bubble.setAttribute(
    'd',
    outline +
      'm0 9v4h11v-4zm17 0a4 4 0 1 0 0 8 4 4 0 1 0 0-8zm0 2.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 1 1 0-3.2z',
  )
  bubble.setAttribute('fill-rule', 'evenodd')
  // Use the headline's text brightness rather than the OS theme. An image
  // caption can be white even on an otherwise light page.
  const color = getComputedStyle(node.parentElement).color
  const [r, g, b] = color
    .match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    ?.slice(1)
    .map(Number) || [0, 0, 0]
  const lightText = r * 0.213 + g * 0.715 + b * 0.072 > 160
  const contrast = lightText ? '#111' : 'white'
  bubble.setAttribute('fill', lightText ? 'white' : '#111')
  const backing = document.createElementNS(ns, 'path')
  backing.setAttribute('d', outline)
  backing.setAttribute('fill', contrast)
  backing.setAttribute('stroke', contrast)
  backing.setAttribute('stroke-width', '2')
  backing.setAttribute('stroke-linejoin', 'round')
  svg.append(backing, bubble)
  mark.attachShadow({ mode: 'open' }).append(svg)
  mark.style.cssText = `
    all: initial !important;
    display: inline-block !important;
    width: clamp(12px, .92em, 18px) !important;
    height: clamp(12px, .92em, 18px) !important;
    font-size: inherit !important;
    vertical-align: -.06em !important;
    margin-right: .28em !important;
    pointer-events: none !important;
    user-select: none !important;
  `
  node.before(mark)
  return mark
}

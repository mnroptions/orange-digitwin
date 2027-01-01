/**
 * Skip link: off-screen until focused, then a pill at the top-left that jumps
 * to the page's main content (the element with id "main").
 */
export function SkipLink() {
  return (
    <a href="#main" className="skip-link">
      Skip to main content
    </a>
  )
}
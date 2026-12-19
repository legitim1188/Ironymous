import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import { NAV } from '../nav'

/** iPhone: alles, was nicht in die Tab-Leiste passt. */
export default function MorePage() {
  const items = NAV.filter((n) => n.desktopOnly)
  return (
    <section>
      <h1>Mehr</h1>
      <ul className="menu">
        {items.map((n) => (
          <li key={n.to}>
            <Link to={n.to} className="menu-link">
              <span className="menu-icon">
                <Icon name={n.icon} />
              </span>
              <span>{n.label}</span>
              <Icon name="chevron" size={20} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

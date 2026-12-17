import { useState, useRef, useEffect } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'

export interface FilterOption {
  value: string
  label: string
  sublabel?: string
}

export interface FilterCategory {
  key: string
  label: string
  options: FilterOption[]
  selected: string
  defaultValue?: string
  onChange: (value: string) => void
}

interface FilterPopoverProps {
  categories: FilterCategory[]
  onApply?: () => void
  onClearAll?: () => void
}

export function FilterPopover({ categories, onApply, onClearAll }: FilterPopoverProps) {
  const [open, setOpen] = useState(false)
  const [activeTab, setActiveTab] = useState(categories[0]?.key || '')
  const [searchTerm, setSearchTerm] = useState('')
  const [draft, setDraft] = useState<Record<string, string>>({})
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      const initial: Record<string, string> = {}
      categories.forEach((c) => {
        initial[c.key] = c.selected
      })
      setDraft(initial)
      if (!categories.some((c) => c.key === activeTab) && categories[0]) {
        setActiveTab(categories[0].key)
      }
      setSearchTerm('')
    }
  }, [open])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  const activeCategory = categories.find((c) => c.key === activeTab) || categories[0]
  const activeCount = categories.filter((c) => c.selected && c.selected !== (c.defaultValue ?? 'all')).length

  const filteredOptions = (activeCategory?.options || []).filter((opt) =>
    opt.label.toLowerCase().includes(searchTerm.trim().toLowerCase()) ||
    (opt.sublabel || '').toLowerCase().includes(searchTerm.trim().toLowerCase())
  )

  const currentDraftVal = activeCategory ? (draft[activeCategory.key] ?? 'all') : 'all'

  const handleApply = () => {
    categories.forEach((c) => {
      const nextVal = draft[c.key] ?? 'all'
      if (nextVal !== c.selected) {
        c.onChange(nextVal)
      }
    })
    setOpen(false)
    if (onApply) {
      setTimeout(onApply, 0)
    }
  }

  const handleClearAll = () => {
    const cleared: Record<string, string> = {}
    categories.forEach((c) => {
      cleared[c.key] = 'all'
      c.onChange('all')
    })
    setDraft(cleared)
    setOpen(false)
    if (onClearAll) {
      onClearAll()
    } else if (onApply) {
      setTimeout(onApply, 0)
    }
  }

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Filter"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          height: 38,
          padding: activeCount > 0 ? '0 12px' : '0 10px',
          borderRadius: 10,
          border: activeCount > 0 || open ? '1px solid #0284c7' : '1px solid #cbd5e1',
          background: activeCount > 0 || open ? '#0284c7' : '#ffffff',
          color: activeCount > 0 || open ? '#ffffff' : '#334155',
          cursor: 'pointer',
          fontWeight: 600,
          fontSize: '0.85rem',
        }}
      >
        <SlidersHorizontal size={16} />
        {activeCount > 0 && <span>{activeCount}</span>}
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 8px)',
            width: 520,
            maxWidth: '92vw',
            background: '#ffffff',
            borderRadius: 14,
            border: '1px solid #e2e8f0',
            boxShadow: '0 18px 40px -12px rgba(15, 23, 42, 0.22)',
            zIndex: 1200,
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', minHeight: 280 }}>
            {/* Left category tabs */}
            <div
              style={{
                width: 170,
                borderRight: '1px solid #e2e8f0',
                background: '#f8fafc',
                padding: '8px 0',
              }}
            >
              {categories.map((cat) => {
                const isSelectedTab = cat.key === activeCategory?.key
                const isFiltered = (draft[cat.key] ?? 'all') !== 'all'
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(cat.key)
                      setSearchTerm('')
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '10px 16px',
                      border: 'none',
                      background: isSelectedTab ? '#e0f2fe' : 'transparent',
                      color: isSelectedTab ? '#0284c7' : '#334155',
                      fontWeight: isSelectedTab ? 600 : 500,
                      fontSize: '0.88rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>{cat.label}</span>
                    {isFiltered && (
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          background: '#0284c7',
                        }}
                      />
                    )}
                  </button>
                )
              })}
            </div>

            {/* Right options list */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: 12 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  border: '1px solid #cbd5e1',
                  borderRadius: 10,
                  padding: '6px 10px',
                  marginBottom: 10,
                }}
              >
                <Search size={15} style={{ color: '#94a3b8', flexShrink: 0 }} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={`Search ${activeCategory?.label.toLowerCase() || ''}`}
                  style={{
                    border: 'none',
                    outline: 'none',
                    width: '100%',
                    fontSize: '0.86rem',
                    minHeight: 24,
                    padding: 0,
                    background: 'transparent',
                  }}
                />
              </div>

              <div style={{ flex: 1, maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {filteredOptions.map((opt) => {
                  const checked = currentDraftVal === opt.value
                  return (
                    <label
                      key={opt.value}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 8px',
                        borderRadius: 8,
                        cursor: 'pointer',
                        background: checked ? '#f0f9ff' : 'transparent',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setDraft((prev) => ({
                              ...prev,
                              [activeCategory.key]: checked ? 'all' : opt.value,
                            }))
                          }
                        />
                        <span style={{ fontSize: '0.88rem', color: '#0f172a', fontWeight: checked ? 600 : 400 }}>
                          {opt.label}
                        </span>
                      </span>
                      {opt.sublabel && (
                        <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>{opt.sublabel}</span>
                      )}
                    </label>
                  )
                })}
                {filteredOptions.length === 0 && (
                  <div style={{ padding: 16, textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                    No matching options
                  </div>
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingTop: 8,
                  marginTop: 8,
                  borderTop: '1px solid #f1f5f9',
                  fontSize: '0.8rem',
                  color: '#64748b',
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      [activeCategory.key]: 'all',
                    }))
                  }
                  style={{
                    border: 'none',
                    background: 'none',
                    color: currentDraftVal !== 'all' ? '#0284c7' : '#94a3b8',
                    cursor: 'pointer',
                    padding: 0,
                    fontWeight: 500,
                  }}
                >
                  Clear
                </button>
                <span>
                  {currentDraftVal !== 'all' ? 1 : 0} of {activeCategory?.options.length || 0}
                </span>
              </div>
            </div>
          </div>

          {/* Bottom bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 14px',
              borderTop: '1px solid #e2e8f0',
              background: '#ffffff',
            }}
          >
            <button
              type="button"
              onClick={handleClearAll}
              style={{
                border: 'none',
                background: 'none',
                color: '#0284c7',
                fontWeight: 600,
                fontSize: '0.86rem',
                cursor: 'pointer',
                padding: '4px 6px',
              }}
            >
              Clear all
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{
                  padding: '6px 16px',
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
                  fontWeight: 600,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                style={{
                  padding: '6px 18px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#0284c7',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

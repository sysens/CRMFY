import { useEffect, type RefObject } from 'react'

/** Ochiq ro'yxatni tashqariga bosilganda, fokus chiqib ketganda (Tab) yoki Escape bosilganda yopadi (setter'lar — useState'niki).
 * Tanlanmagan qidiruv matni ham tozalanadi: aks holda maydon qayta ochilganda eski matn qaytib, yangisiga qo'shilib ketadi. */
export function useDropdownDismiss(
  containerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  setIsOpen: (open: boolean) => void,
  setSearchText: (text: string) => void
) {
  useEffect(() => {
    if (!isOpen) return

    function close() {
      setIsOpen(false)
      setSearchText('')
    }

    function handleOutside(event: Event) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        close()
      }
    }
    // Escape faqat ro'yxatni yopadi. window'da capture: Radix Dialog uni document'da ushlaydi va butun oynani yopardi
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }

    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('focusin', handleOutside)
    window.addEventListener('keydown', handleEscape, { capture: true })
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('focusin', handleOutside)
      window.removeEventListener('keydown', handleEscape, { capture: true })
    }
  }, [containerRef, isOpen, setIsOpen, setSearchText])
}

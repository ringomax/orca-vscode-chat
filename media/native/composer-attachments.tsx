import { CodeXml } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { NativeChatAttachButton } from '../../vendor/native-chat/src/renderer/src/components/native-chat/composer/controls/NativeChatAttachButton'
import { Button } from '../../vendor/native-chat/src/renderer/src/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../vendor/native-chat/src/renderer/src/components/ui/tooltip'

export function EditorSelectionButton({
  id,
  side = false,
  onClick
}: {
  id?: string
  side?: boolean
  onClick?: () => void
}) {
  const label = 'Attach editor selection'
  return <TooltipProvider><Tooltip>
    <TooltipTrigger asChild>
      <Button id={id} type="button" variant="ghost" size="icon-sm"
        aria-label={side ? label + ' to side chat' : label} onClick={onClick}>
        <CodeXml className="size-4" />
      </Button>
    </TooltipTrigger>
    <TooltipContent side="top" sideOffset={4}>{label}</TooltipContent>
  </Tooltip></TooltipProvider>
}

export function mountAttachButton(host: HTMLElement, onAttach: () => void) {
  const root = createRoot(host)
  let disabled: boolean | undefined
  return {
    update(next: boolean) {
      if (disabled === next) return
      disabled = next
      root.render(<TooltipProvider><NativeChatAttachButton disabled={next} onAttach={onAttach} /></TooltipProvider>)
    },
    dispose() {
      queueMicrotask(() => root.unmount())
    }
  }
}

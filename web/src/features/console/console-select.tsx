import { Field, FieldLabel } from "@/components/ui/field"
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select"

export type SelectOption = { label: string; value: string }

export function ConsoleSelect({ label, value, options, disabled, popupClassName, alignItemWithTrigger = true, onValueChange }: { label: string; value: string; options: SelectOption[]; disabled?: boolean; popupClassName?: string; alignItemWithTrigger?: boolean; onValueChange: (value: string) => void }) {
  return (
    <Field className="console-field">
      <FieldLabel>{label}</FieldLabel>
      <Select items={options} value={value} disabled={disabled} onValueChange={(next) => onValueChange(String(next || ""))}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectPopup className={popupClassName} alignItemWithTrigger={alignItemWithTrigger}>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectPopup>
      </Select>
    </Field>
  )
}

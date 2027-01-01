import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { type ComponentProps, useRef } from "react";
import { useTranslation } from "react-i18next";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "./ui/input";
export function SearchInput({
  onClear,
  wrapperClassName,
  ...props
}: ComponentProps<typeof InputGroupInput> & { onClear: () => void; wrapperClassName?: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <InputGroup className={wrapperClassName}>
      <InputGroupAddon>
        <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput ref={ref} className="[&::-webkit-search-cancel-button]:hidden" {...props} />
      {props.value ? (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            aria-label={t("messages.clearSearch")}
            disabled={props.disabled || props.readOnly}
            onClick={() => {
              onClear();
              ref.current?.focus();
            }}
          >
            <X size={14} weight="bold" />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

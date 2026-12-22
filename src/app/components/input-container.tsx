"use client";
import { Input } from "@/components/ui/input";
import React, { ChangeEvent, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface InputType {
  variant:
    | "text"
    | "email"
    | "text-area"
    | "tel"
    | "select"
    | "link"
    | "password";
  label: string;
  value: string | any;
  name: string;
  placeholder: string;
  options?: string[];
  onChange?: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  /** Selects report the chosen value directly (no input change event). */
  onSelect?: (value: string) => void;
}

const FIELD_CLASS =
  "h-12 rounded-lg border border-input bg-background p-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const InputContainer = ({
  label,
  value,
  name,
  placeholder,
  variant,
  options = [],
  onChange,
  onSelect,
}: InputType) => {
  const [showPassword, setShowPassword] = useState(false);

  const handlePassword = () => {
    setShowPassword((prevShowPassword) => !prevShowPassword);
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      {variant === "text" ? (
        <Input
          type="text"
          name={name}
          value={value}
          placeholder={placeholder}
          className={FIELD_CLASS}
          onChange={onChange}
          required
        />
      ) : variant === "email" ? (
        <Input
          type="email"
          name={name}
          value={value}
          placeholder={placeholder}
          className={FIELD_CLASS}
          onChange={onChange}
        />
      ) : variant === "select" ? (
        <Select
          value={value}
          onValueChange={(next) => {
            onSelect?.(next);
          }}
        >
          <SelectTrigger className={FIELD_CLASS + " w-full text-left"}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : variant === "text-area" ? (
        <Textarea
          name={name}
          value={value}
          placeholder={placeholder}
          onChange={onChange}
          className="min-h-[100px] rounded-lg border border-input bg-background p-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      ) : variant === "password" ? (
        <div className="relative">
          <Input
            type={showPassword ? "text" : "password"}
            name={name}
            value={value}
            placeholder={placeholder}
            className={FIELD_CLASS}
            onChange={onChange}
            required
          />
          <span
            aria-hidden="true"
            className="absolute right-3 top-1/2 -translate-y-1/2 transform cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
            onClick={handlePassword}
          >
            {showPassword ? (
              <Eye className="h-[18px] w-[18px]" />
            ) : (
              <EyeOff className="h-[18px] w-[18px]" />
            )}
          </span>
        </div>
      ) : null}
    </div>
  );
};

export { InputContainer };

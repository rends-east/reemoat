import { CalendarDays, CircleDot, Hash, Link2, SquareCheck, Type, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { LabelDot, PersonAvatar } from "../parts";
import type { MenuIcon } from "../../ui/kit/menuModel";
import type { LabelColor, Member, PropertyType, PropertyValue, TeamProperty } from "../types";
import { personWords } from "./model";

export const TYPE_ICON: Record<PropertyType, MenuIcon> = { select: CircleDot, number: Hash, date: CalendarDays, text: Type, checkbox: SquareCheck, person: UserRound, link: Link2 };

export function TypeMark({ type, size = 14 }: { type: PropertyType; size?: number }): ReactNode {
  return <Icon as={TYPE_ICON[type]} size={size} />;
}

export function OptionDot({ color }: { color: string }): ReactNode {
  return <LabelDot color={color as LabelColor} />;
}

/** What stands before a value: an option's colour, a face, else the type. */
export function ValueMark({ property, value, members, size = 14 }: { property: TeamProperty; value: PropertyValue | undefined; members: readonly Member[]; size?: number }): ReactNode {
  if (property.type === "select") {
    const option = property.options.find((one) => one.id === value);
    return option === undefined ? <TypeMark type="select" size={size} /> : <OptionDot color={option.color} />;
  }
  if (property.type === "person" && typeof value === "string") return <PersonAvatar id={value} name={personWords(members, value)} size={16} />;
  return <TypeMark type={property.type} size={size} />;
}

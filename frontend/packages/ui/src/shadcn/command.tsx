import { CheckIcon } from '@orvya/ui/icons';
import * as React from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { cn } from 'cn';

import { MenuIcons } from '../menu-icons';

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        'flex size-full flex-col overflow-hidden rounded-xl bg-popover px-0 py-1 text-popover-foreground',
        className,
      )}
      {...props}
    />
  );
}

function CommandList({
  className,
  label,
  'aria-label': ariaLabel,
  children,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      // O cmdk só lê `label`: sem isto, o aria-label daria lugar ao padrão "Suggestions".
      label={label ?? ariaLabel}
      className={cn(
        'no-scrollbar max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto outline-none',
        className,
      )}
      {...props}
    >
      <MenuIcons>{children}</MenuIcons>
    </CommandPrimitive.List>
  );
}

function CommandItem({ className, children, ...props }: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        "group/command-item relative flex cursor-default items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm leading-5 outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-selected:bg-accent data-selected:text-accent-foreground [&_:is(svg,[data-symbol])]:pointer-events-none [&_:is(svg,[data-symbol])]:shrink-0 [&_:is(svg,[data-symbol]):not([class*='size-'])]:size-4 data-selected:*:[:is(svg,[data-symbol])]:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
      <CheckIcon className="ml-auto hidden group-data-[checked=true]/command-item:block group-has-data-[slot=command-shortcut]/command-item:hidden" />
    </CommandPrimitive.Item>
  );
}

export { Command, CommandList, CommandItem };

# Reader Buddy UI Redesign Plan

## UX Principles Applied

### 1. Progressive Disclosure
- Show only essential controls by default
- Advanced features hidden in collapsible sections
- Reduce cognitive load for new users

### 2. Visual Hierarchy
- Primary actions (Play/Pause) are most prominent
- Secondary controls (speed, volume) are accessible but not dominant
- Settings are tucked away but discoverable

### 3. Fitts' Law
- Larger click targets for primary actions
- Most used controls are easiest to reach
- Minimize precise movements required

### 4. Consistency
- Unified icon style (Lucide)
- Consistent spacing and alignment
- Predictable interaction patterns

### 5. Context-Aware UI
- Different states for playing vs stopped
- Show relevant controls based on context
- Hide irrelevant options

## New UI Structure

### Compact Mode (Default)
```
┌─────────────────────────────────┐
│ [≡] Reader Buddy        [📶][_][x]│ <- Header (always visible)
├─────────────────────────────────┤
│     ◀  ⏸️  ▶     🔊 ────────     │ <- Primary controls
│     └──┘                        │
│   Progress: ████████░░░ 3:45    │ <- Progress (when playing)
└─────────────────────────────────┘
```

### Expanded Mode (on click/tap of settings icon)
```
┌─────────────────────────────────┐
│ [≡] Reader Buddy        [📶][⚙][x]│
├─────────────────────────────────┤
│     ◀  ⏸️  ▶     🔊 ────────     │
│   Progress: ████████░░░ 3:45    │
├─────────────────────────────────┤
│ ▼ Playback                      │ <- Collapsible sections
│   Speed: [1.0x ▼]               │
│   Voice: [Bella ▼]              │
├─────────────────────────────────┤
│ ▶ Advanced Settings             │ <- Collapsed by default
└─────────────────────────────────┘
```

## Design Elements

### Colors
- Primary: #4F46E5 (Indigo)
- Success: #10B981 (Green)
- Danger: #EF4444 (Red)
- Background: White/Dark based on theme
- Subtle shadows for depth

### Typography
- Clear hierarchy with font sizes
- System fonts for performance
- Proper contrast ratios

### Animations
- Smooth transitions (respecting prefers-reduced-motion)
- Subtle hover effects
- Loading states

### Spacing
- Consistent padding (8px unit system)
- Proper touch targets (min 44px)
- Visual grouping through proximity
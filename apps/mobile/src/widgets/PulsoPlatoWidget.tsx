import React from 'react';
import { FlexWidget, TextWidget, type HexColor } from 'react-native-android-widget';

export interface PulsoWidgetData {
  calories: number;
  targetCalories: number;
  protein: number;
  targetProtein: number;
  carbs: number;
  targetCarbs: number;
  fat: number;
  targetFat: number;
  isLight: boolean;
}

interface MacroRowProps {
  label: string;
  value: number;
  target: number;
  barColor: HexColor;
  trackColor: HexColor;
  labelColor: HexColor;
  valueColor: HexColor;
}

const MacroWidgetRow: React.FC<MacroRowProps> = ({
  label,
  value,
  target,
  barColor,
  trackColor,
  labelColor,
  valueColor,
}) => {
  const safeTarget = Math.max(1, target);
  const ratio = Math.max(0, Math.min(1, value / safeTarget));
  const fillFlex = ratio > 0 ? Math.max(4, Math.round(ratio * 100)) : 0;
  const restFlex = Math.max(0, 100 - fillFlex);

  return (
    <FlexWidget style={{ width: 'match_parent', flexDirection: 'column', marginBottom: 5 }}>
      <FlexWidget
        style={{
          width: 'match_parent',
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 3,
        }}
      >
        <TextWidget
          text={label}
          style={{ fontSize: 11, fontWeight: '700', color: labelColor }}
        />
        <TextWidget
          text={`${value}g / ${target}g`}
          style={{ fontSize: 11, fontWeight: '700', color: valueColor }}
        />
      </FlexWidget>
      <FlexWidget
        style={{
          width: 'match_parent',
          height: 6,
          flexDirection: 'row',
          backgroundColor: trackColor,
          borderRadius: 4,
          overflow: 'hidden',
        }}
      >
        {fillFlex > 0 ? (
          <FlexWidget
            style={{
              flex: fillFlex,
              height: 'match_parent',
              backgroundColor: barColor,
              borderRadius: 4,
            }}
          />
        ) : null}
        {restFlex > 0 ? (
          <FlexWidget
            style={{
              flex: restFlex,
              height: 'match_parent',
              backgroundColor: trackColor,
            }}
          />
        ) : null}
      </FlexWidget>
    </FlexWidget>
  );
};

export const PulsoPlatoWidget: React.FC<PulsoWidgetData> = ({
  calories,
  targetCalories,
  protein,
  targetProtein,
  carbs,
  targetCarbs,
  fat,
  targetFat,
  isLight,
}) => {
  const bg: HexColor = isLight ? '#FFFFFF' : '#131C26';
  const border: HexColor = isLight ? '#CBD5E1' : '#243447';
  const text: HexColor = isLight ? '#0F172A' : '#F8FAFC';
  const textSub: HexColor = isLight ? '#475569' : '#94A3B8';
  const track: HexColor = isLight ? '#E2E8F0' : '#1E2D3D';
  const primary: HexColor = isLight ? '#059669' : '#10B981';
  const sky: HexColor = isLight ? '#0284C7' : '#38BDF8';
  const amber: HexColor = isLight ? '#D97706' : '#F59E0B';
  const rose: HexColor = isLight ? '#E11D48' : '#F43F5E';

  const remaining = targetCalories - calories;
  const isSurplus = remaining < -150;

  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: bg,
        borderColor: border,
        borderWidth: 1,
        borderRadius: 20,
        padding: 12,
      }}
    >
      {/* Header: Brand + Today's Kcal */}
      <FlexWidget
        style={{
          width: 'match_parent',
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 6,
        }}
      >
        <TextWidget
          text="Pulso & Plato"
          style={{ fontSize: 13, fontWeight: '800', color: text }}
        />
        <TextWidget
          text={`${calories} / ${targetCalories} kcal`}
          style={{
            fontSize: 12,
            fontWeight: '800',
            color: isSurplus ? rose : primary,
          }}
        />
      </FlexWidget>

      {/* 3 Macro Progress Bars */}
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'column' }}>
        <MacroWidgetRow
          label="Proteína"
          value={protein}
          target={targetProtein}
          barColor={sky}
          trackColor={track}
          labelColor={textSub}
          valueColor={text}
        />
        <MacroWidgetRow
          label="Carbos"
          value={carbs}
          target={targetCarbs}
          barColor={amber}
          trackColor={track}
          labelColor={textSub}
          valueColor={text}
        />
        <MacroWidgetRow
          label="Grasas"
          value={fat}
          target={targetFat}
          barColor={rose}
          trackColor={track}
          labelColor={textSub}
          valueColor={text}
        />
      </FlexWidget>

      {/* Primary CTA Button -> Opens Hoy straight to "Registrar lo que comiste hoy" */}
      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: 'kairofit://log-meal' }}
        accessibilityLabel="Ingresar Comida en Pulso y Plato"
        style={{
          width: 'match_parent',
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: primary,
          borderRadius: 12,
          paddingVertical: 8,
          paddingHorizontal: 12,
          marginTop: 4,
        }}
      >
        <TextWidget
          text="＋ Ingresar Comida"
          style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}
        />
      </FlexWidget>
    </FlexWidget>
  );
};

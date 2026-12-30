import React, { useEffect, useRef } from "react";
import {
  View,
  Text,
  Animated,
  Easing,
  TouchableWithoutFeedback,
  StyleSheet,
} from "react-native";
import AppIcon from "./AppIcons";

export default function WelcomeSplash({ colors, onFinish }) {
  const containerOpacity = useRef(new Animated.Value(1)).current;
  const containerScale = useRef(new Animated.Value(1)).current;

  const logoScale = useRef(new Animated.Value(0.25)).current;
  const logoTranslateY = useRef(new Animated.Value(30)).current;
  const logoRotate = useRef(new Animated.Value(-1)).current;

  const ringScale = useRef(new Animated.Value(0.5)).current;
  const ringOpacity = useRef(new Animated.Value(0.65)).current;

  const titleOpacity = useRef(new Animated.Value(0)).current;
  const titleY = useRef(new Animated.Value(20)).current;

  const chipsOpacity = useRef(new Animated.Value(0)).current;
  const chipsY = useRef(new Animated.Value(16)).current;

  const barScaleX = useRef(new Animated.Value(0.05)).current;
  const finishedRef = useRef(false);

  const finishNow = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    Animated.parallel([
      Animated.timing(containerOpacity, {
        toValue: 0,
        duration: 340,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(containerScale, {
        toValue: 1.05,
        duration: 340,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(() => {
      onFinish?.();
    });
  };

  useEffect(() => {
    // 1. Logo bật nảy mạnh ("nhảy ra") + vòng hào quang lan tỏa
    Animated.parallel([
      Animated.spring(logoScale, {
        toValue: 1,
        friction: 4.8,
        tension: 95,
        useNativeDriver: true,
      }),
      Animated.spring(logoTranslateY, {
        toValue: 0,
        friction: 5.2,
        tension: 85,
        useNativeDriver: true,
      }),
      Animated.timing(logoRotate, {
        toValue: 0,
        duration: 520,
        easing: Easing.out(Easing.back(1.6)),
        useNativeDriver: true,
      }),
      Animated.timing(ringScale, {
        toValue: 1.85,
        duration: 1100,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(ringOpacity, {
        toValue: 0,
        duration: 1100,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();

    // 2. Chữ chào mừng trượt lên mượt mà
    Animated.sequence([
      Animated.delay(260),
      Animated.parallel([
        Animated.timing(titleOpacity, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(titleY, {
          toValue: 0,
          friction: 6.5,
          tension: 75,
          useNativeDriver: true,
        }),
      ]),
    ]).start();

    // 3. Các thẻ tính năng nảy lên kế tiếp
    Animated.sequence([
      Animated.delay(520),
      Animated.parallel([
        Animated.timing(chipsOpacity, {
          toValue: 1,
          duration: 380,
          useNativeDriver: true,
        }),
        Animated.spring(chipsY, {
          toValue: 0,
          friction: 6.5,
          tension: 80,
          useNativeDriver: true,
        }),
      ]),
    ]).start();

    // 4. Thanh tiến độ chạy mượt rồi thoát tự động sau ~2.1s
    Animated.timing(barScaleX, {
      toValue: 1,
      duration: 1850,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start();

    const timer = setTimeout(finishNow, 2100);
    return () => clearTimeout(timer);
  }, []);

  const spin = logoRotate.interpolate({
    inputRange: [-1, 0],
    outputRange: ["-14deg", "0deg"],
  });

  return (
    <TouchableWithoutFeedback onPress={finishNow}>
      <Animated.View
        style={[
          styles.overlay,
          {
            backgroundColor: colors.bg,
            opacity: containerOpacity,
            transform: [{ scale: containerScale }],
          },
        ]}
      >
        <View style={styles.center}>
          {/* Vòng sóng lan tỏa phía sau logo */}
          <View style={styles.logoStage}>
            <Animated.View
              style={[
                styles.pulseRing,
                {
                  borderColor: colors.green,
                  backgroundColor: colors.greenSoft,
                  opacity: ringOpacity,
                  transform: [{ scale: ringScale }],
                },
              ]}
            />

            <Animated.View
              style={[
                styles.logoBox,
                {
                  backgroundColor: colors.green,
                  transform: [
                    { translateY: logoTranslateY },
                    { scale: logoScale },
                    { rotate: spin },
                  ],
                },
              ]}
            >
              <AppIcon name="sprout" size={44} color="#ffffff" strokeWidth={2.2} />
            </Animated.View>
          </View>

          {/* Lời chào mừng */}
          <Animated.View
            style={{
              alignItems: "center",
              gap: 6,
              opacity: titleOpacity,
              transform: [{ translateY: titleY }],
            }}
          >
            <View
              style={[
                styles.welcomePill,
                { backgroundColor: colors.greenSoft, borderColor: colors.greenBorder },
              ]}
            >
              <Text style={[styles.welcomePillText, { color: colors.green }]}>
                CHÀO MỪNG TRỞ LẠI
              </Text>
            </View>
            <Text style={[styles.title, { color: colors.text }]}>AgriSense IoT</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Hệ Thống Chăm Sóc Vườn Rau Thông Minh • Nhóm 8
            </Text>
          </Animated.View>

          {/* 3 huy hiệu công nghệ */}
          <Animated.View
            style={[
              styles.chipsRow,
              {
                opacity: chipsOpacity,
                transform: [{ translateY: chipsY }],
              },
            ]}
          >
            {["ESP32-S3", "AI YOLOv8", "MQTT Cloud"].map((label) => (
              <View
                key={label}
                style={[
                  styles.chip,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.chipText, { color: colors.textSecondary }]}>{label}</Text>
              </View>
            ))}
          </Animated.View>

          {/* Thanh khởi động */}
          <View style={[styles.barTrack, { backgroundColor: colors.border }]}>
            <Animated.View
              style={[
                styles.barFill,
                {
                  backgroundColor: colors.green,
                  transform: [{ scaleX: barScaleX }],
                },
              ]}
            />
          </View>

          <Text style={[styles.skipHint, { color: colors.muted }]}>
            Đang đồng bộ hệ thống... (Chạm để vào ngay)
          </Text>
        </View>
      </Animated.View>
    </TouchableWithoutFeedback>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 999,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  center: {
    width: "100%",
    maxWidth: 340,
    alignItems: "center",
    gap: 18,
  },
  logoStage: {
    width: 112,
    height: 112,
    alignItems: "center",
    justifyContent: "center",
  },
  pulseRing: {
    position: "absolute",
    width: 88,
    height: 88,
    borderRadius: 28,
    borderWidth: 2,
  },
  logoBox: {
    width: 84,
    height: 84,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#059669",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.32,
    shadowRadius: 18,
    elevation: 8,
  },
  welcomePill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 2,
  },
  welcomePillText: {
    fontSize: 10.5,
    fontWeight: "900",
    letterSpacing: 1,
  },
  title: {
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: -0.6,
  },
  subtitle: {
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 19,
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  barTrack: {
    width: 190,
    height: 5,
    borderRadius: 999,
    overflow: "hidden",
    marginTop: 6,
  },
  barFill: {
    width: "100%",
    height: "100%",
    borderRadius: 999,
  },
  skipHint: {
    fontSize: 11.5,
    fontWeight: "600",
  },
});

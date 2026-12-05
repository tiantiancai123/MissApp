/* eslint-disable @typescript-eslint/no-require-imports -- Bundled offline artwork. */
import React from "react";
import {
  ImageBackground,
  Platform,
  SafeAreaView as NativeSafeAreaView,
  StyleSheet,
  Text as NativeText,
  type TextProps,
  type ViewProps,
  View,
} from "react-native";
import { C } from "../lib/theme";
const texture = require("../../assets/newsprint-background-v3.jpg");
export const paperTexture = texture;
export const newsPhoto = require("../../assets/newsprint-cafe.jpg");
export const serif = Platform.select({
  ios: "Songti SC",
  android: "serif",
  default: '"Songti SC", "STSong", serif',
});
export function Text({ style, ...props }: TextProps) {
  const flat = StyleSheet.flatten(style);
  const heading = (flat?.fontSize || 14) >= 20;
  return (
    <NativeText
      {...props}
      style={[{ color: C.text }, heading && { fontFamily: serif }, style]}
    />
  );
}
export function PaperCanvas({ children, style }: ViewProps) {
  return (
    <View style={[{flex:1,minHeight:0,backgroundColor:C.bg},style]}>
      <ImageBackground source={texture} resizeMode="stretch" style={{flex:1,minHeight:0,marginHorizontal:3,paddingHorizontal:8,paddingTop:14,paddingBottom:5}}>
        {children}
      </ImageBackground>
    </View>
  );
}
/** Place inside a ScrollView so the paper and its folds move with the content. */
export function PaperSheet({ children, style }: ViewProps) {
  return (
    <ImageBackground
      testID="scrolling-paper"
      source={texture}
      resizeMode="stretch"
      style={[{ flexGrow: 1, backgroundColor: C.bg }, style]}
    >
      {children}
    </ImageBackground>
  );
}
/** Static worn ink, deliberately sparse so labels and touch targets remain readable. */
const INK_FLECKS = [[3,15,3],[8,72,2],[15,9,2],[23,84,3],[31,17,1],[44,89,2],[57,11,2],[66,82,3],[74,19,2],[83,76,2],[91,8,3],[97,62,2],[6,40,1],[94,34,1]] as const;
export function InkWear() {
  return <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFillObject,{overflow:"hidden"}]}>
    {INK_FLECKS.map(([x,y,size],i)=><View key={i} style={{position:"absolute",left:`${x}%`,top:`${y}%`,width:size+2,height:size,backgroundColor:C.bg,opacity:0.48,transform:[{rotate:`${i*23}deg`}]}} />)}
    <View style={{position:"absolute",top:0,left:12,right:7,height:1,backgroundColor:C.bg,opacity:0.55}} />
    <View style={{position:"absolute",bottom:0,left:5,right:17,height:1,backgroundColor:C.bg,opacity:0.4}} />
  </View>;
}
export function PaperFrameWear() {
  return <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFillObject}>
    {[['left',23],['right',65],['left',88]].map(([edge,top],i)=><View key={i} style={{position:"absolute",[edge]:-2,top:`${top}%`,height:6,width:4,backgroundColor:C.bg,transform:[{rotate:i%2?"-19deg":"26deg"}]}} />)}
  </View>;
}
export function Chapter({number,title}:{number:string;title:string}) {
  return <View style={{flexDirection:"row",alignItems:"center",gap:10,borderTopWidth:2,borderBottomWidth:1,borderColor:C.text,paddingVertical:8}}>
    <Text style={{fontFamily:serif,fontSize:43,lineHeight:48,color:C.primary,fontStyle:"italic",fontWeight:"900"}}>{number}</Text>
    <Text style={{fontFamily:serif,fontSize:22,fontWeight:"700",flex:1}}>/ {title}</Text>
  </View>;
}
export function PaperSafeAreaView({ children, style, ...props }: ViewProps) {
  return (
    <PaperCanvas>
      <NativeSafeAreaView {...props} style={[{ flex: 1, minHeight: 0 }, style]}>
        {children}
      </NativeSafeAreaView>
    </PaperCanvas>
  );
}
export function Masthead({ section = "周末生活副刊", compact = false }: { section?: string; compact?: boolean }) {
  return (
    <View style={{ gap: 7, paddingBottom: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: compact ? 6 : 10, paddingRight: compact ? 36 : 0 }}>
        <Text style={{ fontFamily: serif, fontSize: compact ? 21 : 25, fontStyle: "italic" }}>
          miss.
        </Text>
        <Text
          style={{
            fontFamily: serif,
            fontSize: compact ? 21 : 27,
            fontWeight: "900",
            flex: 1,
          }}
        >
          慢生活周末报
        </Text>
      </View>
      <View
        style={{
          borderTopWidth: 3,
          borderBottomWidth: 1,
          borderColor: C.text,
          height: 7,
        }}
      />
      {!compact && <Text style={{ fontSize: 11, letterSpacing: 1, color: C.muted }}>
        {section} · 把时间留给自己
      </Text>}
    </View>
  );
}

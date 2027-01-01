#pragma once

#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"

/** Reading the sidecar's snapshots: a field that is missing, or another kind, is its default. */
namespace KerbsideJson
{
    inline TSharedPtr<FJsonValue> Of(const TSharedPtr<FJsonObject>& O, const TCHAR* Key, EJson Kind)
    {
        const TSharedPtr<FJsonValue> V = O.IsValid() ? O->TryGetField(Key) : nullptr;
        return V.IsValid() && V->Type == Kind ? V : nullptr;
    }
    inline double Num(const TSharedPtr<FJsonObject>& O, const TCHAR* Key, double Default = 0.0) { const auto V = Of(O, Key, EJson::Number); return V ? V->AsNumber() : Default; }
    inline float Float(const TSharedPtr<FJsonObject>& O, const TCHAR* Key, float Default = 0.f) { return static_cast<float>(Num(O, Key, Default)); }
    inline bool HasNum(const TSharedPtr<FJsonObject>& O, const TCHAR* Key) { return Of(O, Key, EJson::Number).IsValid(); }
    inline FString Str(const TSharedPtr<FJsonObject>& O, const TCHAR* Key) { const auto V = Of(O, Key, EJson::String); return V ? V->AsString() : FString(); }
    inline bool Flag(const TSharedPtr<FJsonObject>& O, const TCHAR* Key) { const auto V = Of(O, Key, EJson::Boolean); return V && V->AsBool(); }
    inline TSharedPtr<FJsonObject> Obj(const TSharedPtr<FJsonObject>& O, const TCHAR* Key) { const auto V = Of(O, Key, EJson::Object); return V ? V->AsObject() : nullptr; }
    inline const TArray<TSharedPtr<FJsonValue>>* Arr(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        static const TArray<TSharedPtr<FJsonValue>> None;
        const auto V = Of(O, Key, EJson::Array);
        return V ? &V->AsArray() : &None;
    }
    inline TArray<TSharedPtr<FJsonObject>> Objects(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        TArray<TSharedPtr<FJsonObject>> Out;
        for (const TSharedPtr<FJsonValue>& V : *Arr(O, Key)) if (V.IsValid() && V->Type == EJson::Object) Out.Add(V->AsObject());
        return Out;
    }
    /** "#rrggbb" as linear colour (sRGB as the page gives it). */
    inline bool Paint(const FString& Hex, FLinearColor& Out)
    {
        if (Hex.Len() != 7 || !Hex.StartsWith(TEXT("#"))) return false;
        Out = FLinearColor(FColor::FromHex(Hex));
        return true;
    }
    // (Only what JSON escapes: the engine's own list has the apostrophe in it too, and then nobody could be called O'Neil.)
    inline FString Quoted(const FString& Text)
    {
        return TEXT("\"") + Text.Replace(TEXT("\\"), TEXT("\\\\")).Replace(TEXT("\""), TEXT("\\\"")).Replace(TEXT("\n"), TEXT("\\n")).Replace(TEXT("\r"), TEXT("\\r")).Replace(TEXT("\t"), TEXT("\\t")) + TEXT("\"");
    }
}

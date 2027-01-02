// As much of the engine as KerbsideCarContact.cpp and KerbsideCarDrive.h ask for, so that they can be built and driven without it.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <functional>
#include <initializer_list>
#include <string>
#include <vector>
#define KERBSIDEWORLD_API
#define UE_BIG_NUMBER 3.4e38
using int32 = std::int32_t;
struct FString : std::string { using std::string::string; };
struct FVector2D
{
    double X = 0.0, Y = 0.0;
    static const FVector2D ZeroVector;
    FVector2D() = default;
    FVector2D(double x, double y) : X(x), Y(y) {}
    FVector2D operator+(const FVector2D& o) const { return { X + o.X, Y + o.Y }; }
    FVector2D operator-(const FVector2D& o) const { return { X - o.X, Y - o.Y }; }
    FVector2D operator-() const { return { -X, -Y }; }
    FVector2D operator*(double k) const { return { X * k, Y * k }; }
    FVector2D operator/(double k) const { return { X / k, Y / k }; }
    FVector2D& operator+=(const FVector2D& o) { X += o.X; Y += o.Y; return *this; }
    FVector2D& operator-=(const FVector2D& o) { X -= o.X; Y -= o.Y; return *this; }
    FVector2D& operator*=(double k) { X *= k; Y *= k; return *this; }
    double Size() const { return std::hypot(X, Y); }
    static double DotProduct(const FVector2D& a, const FVector2D& b) { return a.X * b.X + a.Y * b.Y; }
};
inline const FVector2D FVector2D::ZeroVector{};
struct FMath
{
    static double Abs(double v) { return std::fabs(v); }
    static float Abs(float v) { return std::fabs(v); }
    template <class T> static T Square(T v) { return v * v; }
    template <class T> static T Max(T a, T b) { return a > b ? a : b; }
    template <class T> static T Min(T a, T b) { return a < b ? a : b; }
    template <class T> static T Clamp(T v, T lo, T hi) { return v < lo ? lo : v > hi ? hi : v; }
    template <class T> static T Sign(T v) { return v > T(0) ? T(1) : v < T(0) ? T(-1) : T(0); }
    static float Sqrt(float v) { return std::sqrt(v); }
    static float Sin(float v) { return std::sin(v); }
    static float Cos(float v) { return std::cos(v); }
    static float Tan(float v) { return std::tan(v); }
    static float Atan(float v) { return std::atan(v); }
    static float Asin(float v) { return std::asin(v); }
    static float Atan2(float y, float x) { return std::atan2(y, x); }
    static int32 CeilToInt32(double v) { return static_cast<int32>(std::ceil(v)); }
};
template <class T> struct TArray : std::vector<T>
{
    int32 Num() const { return static_cast<int32>(this->size()); }
    void Add(const T& v) { this->push_back(v); }
    void Reset() { this->clear(); }
    void RemoveAt(int32 i) { this->erase(this->begin() + i); }
    T& AddDefaulted_GetRef() { this->emplace_back(); return this->back(); }
    template <class P> T* FindByPredicate(P p) { for (T& v : *this) if (p(v)) return &v; return nullptr; }
};

#include "KerbsideMetal.h"

#include "HAL/PlatformProperties.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Modules/ModuleManager.h"

#if PLATFORM_MAC
#include <atomic>
#include "Mac/MacSystemIncludes.h"   // (first: the system has an FVector of its own, which this hides)
#include "Apple/PreAppleSystemHeaders.h"
#import <AppKit/AppKit.h>
#import <Metal/Metal.h>
#import <QuartzCore/CAMetalLayer.h>
#include <malloc/malloc.h>
#include <os/lock.h>
#include <objc/runtime.h>
#include "Apple/PostAppleSystemHeaders.h"
#endif

namespace
{
/** The engine's block on a Mac (MetalBuffer.cpp, METALHEAP_DEFAULT_BLOCKSIZE): only a request of exactly this is changed. */
constexpr uint64 EngineBlock = 512ull << 20;
int32 WantedMB = 0;

#if PLATFORM_MAC
std::atomic<int32> Made{0};
id<MTLDevice> Device = nil;

/** What the thread asked the size of last. The engine asks how large a thing is and then, on the same thread, for the block
 *  to put it in; only so is it known that the thing goes into a smaller one. Used once: were the block too small after all,
 *  the engine asks again at once, and then has its 512 MB. */
thread_local uint64 Needed = 0;

using FHeap = id (*)(id, SEL, MTLHeapDescriptor*);
using FBuffer = MTLSizeAndAlign (*)(id, SEL, NSUInteger, MTLResourceOptions);
using FTexture = MTLSizeAndAlign (*)(id, SEL, MTLTextureDescriptor*);
using FShape = MTLSizeAndAlign (*)(id, SEL, NSUInteger);
FHeap HeapBefore = nullptr;
FBuffer BufferBefore = nullptr;
FTexture TextureBefore = nullptr;
FShape ShapeBefore = nullptr;

MTLSizeAndAlign Noted(MTLSizeAndAlign Size)
{
    Needed = uint64(Size.size) + uint64(Size.align);
    return Size;
}
MTLSizeAndAlign BufferSize(id Self, SEL Name, NSUInteger Length, MTLResourceOptions Options) { return Noted(BufferBefore(Self, Name, Length, Options)); }
MTLSizeAndAlign TextureSize(id Self, SEL Name, MTLTextureDescriptor* Of) { return Noted(TextureBefore(Self, Name, Of)); }
MTLSizeAndAlign ShapeSize(id Self, SEL Name, NSUInteger Size) { return Noted(ShapeBefore(Self, Name, Size)); }

id NewHeap(id Self, SEL Name, MTLHeapDescriptor* Of)
{
    if (Of.type == MTLHeapTypePlacement && uint64(Of.size) == EngineBlock)
    {
        const uint64 Size = KerbsideMetal::BlockFor(EngineBlock, Needed, WantedMB);
        Needed = 0;
        if (Size != EngineBlock)
        {
            Of.size = NSUInteger(Size);
            // (None to be had at that size: the engine's own, as if nobody had been here.)
            if (id Heap = HeapBefore(Self, Name, Of)) { ++Made; return Heap; }
            Of.size = NSUInteger(EngineBlock);
        }
    }
    return HeapBefore(Self, Name, Of);
}

std::atomic<bool> bUnseen{false};
/** Ours in the place of the device's own; the own is kept to call on. What ours calls is there before ours is. */
template <typename F> bool Replace(Class Of, SEL Name, F Ours, F& Before)
{
    Method Its = class_getInstanceMethod(Of, Name);
    if (!Its) return false;
    Before = reinterpret_cast<F>(method_getImplementation(Its));
    method_setImplementation(Its, reinterpret_cast<IMP>(Ours));
    return true;
}

// While nobody sees the window the engine is given one and the same picture again and again, and that one is never shown. (None
// at all is no way: the engine draws on into the picture before, which has gone, and the graphics fail. New ones that are not
// shown is none either: on another desktop the Mac's FramePacing keeps each of them, twenty a second.)
using FNext = id (*)(id, SEL);
using FShow = void (*)(id, SEL);
FNext NextBefore = nullptr;
FShow ShowBefore = nullptr;
char KeptKey;
id Kept = nil;                      // (by NextDrawable alone, and that under its lock)
os_unfair_lock KeptLock = OS_UNFAIR_LOCK_INIT;

void Show(id Self, SEL Name) { if (!objc_getAssociatedObject(Self, &KeptKey)) ShowBefore(Self, Name); }

id NextDrawable(id Self, SEL Name)
{
    os_unfair_lock_lock(&KeptLock);
    CAMetalLayer* const Layer = Self;
    const id<CAMetalDrawable> Was = Kept;
    const bool bFits = Was && Was.layer == Layer && Was.texture.width == NSUInteger(Layer.drawableSize.width) && Was.texture.height == NSUInteger(Layer.drawableSize.height);
    if (Was && (!bUnseen.load() || !bFits)) { [Kept release]; Kept = nil; }
    id Picture = Kept;
    if (!Picture)
    {
        Picture = NextBefore(Self, Name);
        // (What a picture is made of is the system's own secret: its kind is known from the first one.)
        static bool bKnown = false;
        if (Picture && !bKnown) bKnown = Replace(object_getClass(Picture), @selector(present), &Show, ShowBefore);
        if (Picture && bKnown && bUnseen.load())
        {
            objc_setAssociatedObject(Picture, &KeptKey, @YES, OBJC_ASSOCIATION_RETAIN);
            Kept = [Picture retain];
        }
    }
    os_unfair_lock_unlock(&KeptLock);
    // (The engine takes it as the system gives it: its own only once it has asked for that.)
    return Picture;
}
#endif
}

uint64 KerbsideMetal::BlockFor(uint64 Asked, uint64 For, int32 Wanted)
{
    if (Wanted <= 0 || For == 0) return Asked;
    // (A little over, in whole 2 MB: the engine may set the thing on a coarser step than Metal needs.)
    constexpr uint64 Step = 2ull << 20;
    const uint64 Own = (For + (1ull << 20) + Step - 1) / Step * Step;
    return FMath::Min(Asked, FMath::Max(uint64(Wanted) << 20, Own));
}

int32 KerbsideMetal::BlockMB() { return WantedMB; }

#if PLATFORM_MAC
bool KerbsideMetal::Unseen() { return bUnseen.load(); }
int32 KerbsideMetal::BlocksMade() { return Made.load(); }
float KerbsideMetal::HeldMB() { return Device ? float(Device.currentAllocatedSize / 1048576.0) : 0.f; }
uint64 KerbsideMetal::GiveBackSpare() { return uint64(malloc_zone_pressure_relief(nullptr, 0)); }
#else
bool KerbsideMetal::Unseen() { return false; }
int32 KerbsideMetal::BlocksMade() { return 0; }
float KerbsideMetal::HeldMB() { return 0.f; }
uint64 KerbsideMetal::GiveBackSpare() { return 0; }
#endif

class FKerbsideMetalModule : public IModuleInterface
{
public:
    virtual void StartupModule() override
    {
#if PLATFORM_MAC
        if (IsRunningCommandlet() || FParse::Param(FCommandLine::Get(), TEXT("nullrhi"))) return;
        // (The packed game only: a test's window may be covered, and its pictures are wanted all the same.)
        if (FPlatformProperties::RequiresCookedData() && Replace([CAMetalLayer class], @selector(nextDrawable), &NextDrawable, NextBefore))
        {
            [[NSNotificationCenter defaultCenter] addObserverForName:NSWindowDidChangeOcclusionStateNotification object:nil queue:[NSOperationQueue mainQueue]
                usingBlock:^(NSNotification*)
            {
                bool bSeen = false;
                for (NSWindow* One in [NSApp windows]) bSeen |= (One.occlusionState & NSWindowOcclusionStateVisible) != 0;
                bUnseen = !bSeen;
            }];
        }
        int32 Asked = 128;
        FParse::Value(FCommandLine::Get(), TEXT("KerbsideBlocks="), Asked);
        Device = MTLCreateSystemDefaultDevice();
        if (!Device || Asked <= 0 || Asked >= 512) return;
        const Class Its = object_getClass(Device);
        // The sizes first: a block is made smaller only for a thing whose size was noted.
        const bool bSizes = Replace(Its, @selector(heapBufferSizeAndAlignWithLength:options:), &BufferSize, BufferBefore)
            && Replace(Its, @selector(heapTextureSizeAndAlignWithDescriptor:), &TextureSize, TextureBefore)
            && Replace(Its, @selector(heapAccelerationStructureSizeAndAlignWithSize:), &ShapeSize, ShapeBefore);
        if (!bSizes) return;
        WantedMB = Asked;
        if (!Replace(Its, @selector(newHeapWithDescriptor:), &NewHeap, HeapBefore)) WantedMB = 0;
        UE_LOG(LogTemp, Display, TEXT("Kerbside graphics memory: blocks of %d MB"), WantedMB ? WantedMB : 512);
#endif
    }
    // (Never taken back: blocks are made till the very end.)
    virtual bool SupportsDynamicReloading() override { return false; }
};

IMPLEMENT_MODULE(FKerbsideMetalModule, KerbsideMetal);

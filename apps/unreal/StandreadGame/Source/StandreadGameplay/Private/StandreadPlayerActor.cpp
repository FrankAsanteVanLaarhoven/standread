#include "StandreadPlayerActor.h"
#include "StandreadCoordTransform.h"
#include "Animation/AnimSequence.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Materials/MaterialInterface.h"
#include "UObject/ConstructorHelpers.h"

AStandreadPlayerActor::AStandreadPlayerActor()
{
    PrimaryActorTick.bCanEverTick = false;
    ActorRoot = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    RootComponent = ActorRoot;

    SkeletalMesh = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("SkeletalMesh"));
    SkeletalMesh->SetupAttachment(ActorRoot);
    SkeletalMesh->SetSimulatePhysics(false);
    SkeletalMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);

    static ConstructorHelpers::FObjectFinder<USkeletalMesh> SkelObj(TEXT("/Game/Standread/SK_StandreadFootballer.SK_StandreadFootballer"));
    if (SkelObj.Succeeded())
    {
        SkeletalMesh->SetSkeletalMeshAsset(SkelObj.Object);
        static ConstructorHelpers::FObjectFinder<UAnimSequence> IdleObj(TEXT("/Game/Standread/Animations/AS_Standread_Idle.AS_Standread_Idle"));
        static ConstructorHelpers::FObjectFinder<UAnimSequence> JogObj(TEXT("/Game/Standread/Animations/AS_Standread_Jog.AS_Standread_Jog"));
        static ConstructorHelpers::FObjectFinder<UAnimSequence> SprintObj(TEXT("/Game/Standread/Animations/AS_Standread_Sprint.AS_Standread_Sprint"));
        static ConstructorHelpers::FObjectFinder<UAnimSequence> KickObj(TEXT("/Game/Standread/Animations/AS_Standread_Kick.AS_Standread_Kick"));
        if (IdleObj.Succeeded()) AnimIdle = IdleObj.Object;
        if (JogObj.Succeeded()) AnimJog = JogObj.Object;
        if (SprintObj.Succeeded()) AnimSprint = SprintObj.Object;
        if (KickObj.Succeeded()) AnimKick = KickObj.Object;

        static ConstructorHelpers::FObjectFinder<UMaterialInterface> HomeKitObj(TEXT("/Game/Standread/M_Kit_Home.M_Kit_Home"));
        static ConstructorHelpers::FObjectFinder<UMaterialInterface> AwayKitObj(TEXT("/Game/Standread/M_Kit_Away.M_Kit_Away"));
        if (HomeKitObj.Succeeded()) KitHomeMat = HomeKitObj.Object;
        if (AwayKitObj.Succeeded()) KitAwayMat = AwayKitObj.Object;

        const TArray<FName> SlotNames = SkeletalMesh->GetMaterialSlotNames();
        for (int32 Idx = 0; Idx < SlotNames.Num(); ++Idx)
        {
            if (SlotNames[Idx].ToString().Contains(TEXT("Kit"), ESearchCase::IgnoreCase))
            {
                KitMaterialSlotIndex = Idx;
                break;
            }
        }
        if (KitMaterialSlotIndex == INDEX_NONE && SlotNames.Num() > 0)
        {
            KitMaterialSlotIndex = 0;
        }
    }
    else
    {
        FallbackBodyMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("FallbackBodyMesh"));
        FallbackBodyMesh->SetupAttachment(ActorRoot);
        FallbackBodyMesh->SetSimulatePhysics(false);
        FallbackBodyMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        static ConstructorHelpers::FObjectFinder<UStaticMesh> CylObj(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
        if (CylObj.Succeeded())
        {
            FallbackBodyMesh->SetStaticMesh(CylObj.Object);
            FallbackBodyMesh->SetRelativeScale3D(FVector(0.55f, 0.55f, 1.80f));
            FallbackBodyMesh->SetRelativeLocation(FVector(0.0f, 0.0f, 90.0f));
        }
    }
}

void AStandreadPlayerActor::ApplyAuthoritativeState(const FStandreadPlayerState& State)
{
    ActorId = State.Id;
    Side = State.Side;
    const StandreadCoord::FVec3d P = StandreadCoord::SimToUEPosition(State.X, 0.0, State.Z);
    const double YawDeg = StandreadCoord::SimToUEYawDegrees(State.Yaw);
    SetActorLocationAndRotation(FVector(P.X, P.Y, P.Z), FRotator(0.0, YawDeg, 0.0), false, nullptr, ETeleportType::TeleportPhysics);

    // Presentation-only velocity-driven locomotion lean & stride bob (physics remains disabled).
    const double Speed = FMath::Sqrt(State.Vx * State.Vx + State.Vz * State.Vz);
    const double SpeedRatio = FMath::Clamp(Speed / 8.5, 0.0, 1.0);
    StridePhase += Speed * 0.14;
    const double BobZ = FMath::Abs(FMath::Sin(StridePhase)) * SpeedRatio * 6.5;
    const double LeanPitch = -SpeedRatio * 10.0;

    if (SkeletalMesh)
    {
        if (KitMaterialSlotIndex != INDEX_NONE && AppliedKitSide != State.Side)
        {
            UMaterialInterface* DesiredKit = (State.Side == TEXT("away")) ? KitAwayMat.Get() : KitHomeMat.Get();
            if (DesiredKit)
            {
                SkeletalMesh->SetMaterial(KitMaterialSlotIndex, DesiredKit);
                AppliedKitSide = State.Side;
            }
        }
        SkeletalMesh->SetRelativeLocationAndRotation(FVector(0.0, 0.0, BobZ), FRotator(LeanPitch, 0.0, 0.0));
        // Preserve active one-shot kick animation until it completes playback.
        const bool bKickPlaying = (ActiveAnim == AnimKick) && (AnimKick != nullptr) && SkeletalMesh->IsPlaying();
        if (!bKickPlaying)
        {
            UAnimSequence* TargetAnim = Speed < 0.6 ? AnimIdle.Get() : (Speed <= 4.8 ? AnimJog.Get() : AnimSprint.Get());
            if (TargetAnim && ActiveAnim != TargetAnim)
            {
                SkeletalMesh->PlayAnimation(TargetAnim, true);
                ActiveAnim = TargetAnim;
            }
            if (TargetAnim)
            {
                const float Rate = Speed < 0.6 ? 1.0f : FMath::Clamp(static_cast<float>(Speed / 4.0), 0.75f, 1.5f);
                SkeletalMesh->SetPlayRate(Rate);
            }
        }
    }
    if (FallbackBodyMesh)
    {
        FallbackBodyMesh->SetRelativeLocationAndRotation(FVector(0.0, 0.0, 90.0 + BobZ), FRotator(LeanPitch, 0.0, 0.0));
    }
}

void AStandreadPlayerActor::TriggerKickPresentation()
{
    if (SkeletalMesh && AnimKick)
    {
        SkeletalMesh->PlayAnimation(AnimKick, false);
        SkeletalMesh->SetPlayRate(1.0f);
        ActiveAnim = AnimKick;
    }
}

FVector AStandreadPlayerActor::GetFootSocketWorldLocation() const
{
    return GetActorLocation() + GetActorForwardVector() * 14.0 + FVector(0.0, 0.0, 11.0);
}

UMaterialInterface* AStandreadPlayerActor::GetAppliedKitMaterial() const
{
    if (!SkeletalMesh || KitMaterialSlotIndex == INDEX_NONE) return nullptr;
    return SkeletalMesh->GetMaterial(KitMaterialSlotIndex);
}


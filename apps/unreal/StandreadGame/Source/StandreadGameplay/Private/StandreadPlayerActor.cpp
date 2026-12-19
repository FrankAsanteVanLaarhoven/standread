#include "StandreadPlayerActor.h"
#include "StandreadCoordTransform.h"
#include "Components/StaticMeshComponent.h"
#include "UObject/ConstructorHelpers.h"

AStandreadPlayerActor::AStandreadPlayerActor()
{
    PrimaryActorTick.bCanEverTick = false;
    BodyMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("BodyMesh"));
    RootComponent = BodyMesh;
    BodyMesh->SetSimulatePhysics(false);
    BodyMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    static ConstructorHelpers::FObjectFinder<UStaticMesh> CylObj(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
    if (CylObj.Succeeded())
    {
        BodyMesh->SetStaticMesh(CylObj.Object);
        BodyMesh->SetRelativeScale3D(FVector(0.55f, 0.55f, 1.80f));
        BodyMesh->SetRelativeLocation(FVector(0.0f, 0.0f, 90.0f));
    }
}

void AStandreadPlayerActor::ApplyAuthoritativeState(const FStandreadPlayerState& State)
{
    ActorId = State.Id;
    Side = State.Side;
    const StandreadCoord::FVec3d P = StandreadCoord::SimToUEPosition(State.X, 0.0, State.Z);
    const double YawDeg = StandreadCoord::SimToUEYawDegrees(State.Yaw);
    SetActorLocationAndRotation(FVector(P.X, P.Y, P.Z), FRotator(0.0, YawDeg, 0.0), false, nullptr, ETeleportType::TeleportPhysics);
}

FVector AStandreadPlayerActor::GetFootSocketWorldLocation() const
{
    return GetActorLocation() + GetActorForwardVector() * 14.0 + FVector(0.0, 0.0, 11.0);
}


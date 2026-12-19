#include "StandreadBallActor.h"
#include "StandreadCoordTransform.h"
#include "Components/StaticMeshComponent.h"
#include "UObject/ConstructorHelpers.h"

AStandreadBallActor::AStandreadBallActor()
{
    PrimaryActorTick.bCanEverTick = false;
    BallMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("BallMesh"));
    RootComponent = BallMesh;
    // Strict single-authority invariant: never run UE physics on the match ball.
    BallMesh->SetSimulatePhysics(false);
    BallMesh->SetEnableGravity(false);
    BallMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    static ConstructorHelpers::FObjectFinder<UStaticMesh> BallObj(TEXT("/Game/Standread/SM_StandreadBall.SM_StandreadBall"));
    if (BallObj.Succeeded())
    {
        BallMesh->SetStaticMesh(BallObj.Object);
        BallMesh->SetWorldScale3D(FVector(1.0f));
    }
    else
    {
        static ConstructorHelpers::FObjectFinder<UStaticMesh> SphereObj(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
        if (SphereObj.Succeeded())
        {
            BallMesh->SetStaticMesh(SphereObj.Object);
            // BasicShapes/Sphere has radius 50 cm -> scale to 11 cm radius (0.22)
            BallMesh->SetWorldScale3D(FVector(StandreadCoord::BallRadiusCm / 50.0));
        }
    }
}

void AStandreadBallActor::ApplyAuthoritativeState(double SimX, double SimY, double SimZ)
{
    const StandreadCoord::FVec3d P = StandreadCoord::SimToUEPosition(SimX, SimY, SimZ);
    SetActorLocation(FVector(P.X, P.Y, P.Z), false, nullptr, ETeleportType::TeleportPhysics);
}

